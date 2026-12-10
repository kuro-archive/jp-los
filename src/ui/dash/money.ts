import { useCallback, useMemo } from 'preact/hooks';
import { accountBalances, limitStatus, rateMicroFor, totals } from '../../domain/selectors';
import { formatMoney, parseMinor, parseRateMicro } from '../../domain/money';
import { makeDay } from '../../domain/time';
import {
  CATEGORY_TITLES,
  type AppState,
  type CategoryId,
  type Currency,
  type DayKey,
  type Movement,
  type RecordId,
} from '../../domain/types';
import { commitChange } from '../../store/db';
import {
  addExpense,
  addIncome,
  addRepayment,
  addSavingsTransfer,
  addShift,
  payScheduledDebt,
  reconcileAccount,
  removeMovement,
  updateMovement,
} from '../../store/actions';
import {
  computeUiDiff,
  readUiData,
  type DebtItem,
} from './data';
import { colDocs } from '../../store/docs';
import {
  deviceId,
  getState,
  patchMeta,
  reload as reloadLive,
  useLiveState,
  write,
} from '../../store/live';
import type {
  CalendarEvent,
  CaptureResult,
  DeadlineRow,
  MoneyDraft,
  MoneyPort,
  MoneyView,
  RecentRow,
  Ymd,
} from './model';

const MINUS = '\u2212';
const DEFAULT_SHIFT_MINOR = 500_000;
const DEFAULT_HOURS = 12;
const RECENT_COUNT = 12;

export interface MoneyLive extends MoneyPort {
  /** null, пока база открывается. */
  readonly state: AppState | null;
  readonly reload: () => Promise<void>;
  readonly reconcile: (accountId: RecordId, targetText: string, day: Ymd) => Promise<CaptureResult>;
  readonly payDebt: (debt: DebtItem, day: Ymd) => Promise<CaptureResult>;
  readonly setJpyRate: (rateText: string, day: Ymd) => Promise<CaptureResult>;
  readonly setMonthlyLimit: (limitText: string) => Promise<CaptureResult>;
  readonly editMovement: (
    id: RecordId,
    patch: {
      amountText: string;
      toAmountText?: string;
      day: Ymd;
      note: string;
      category?: CategoryId;
    },
  ) => Promise<CaptureResult>;
  readonly deleteMovement: (id: RecordId) => Promise<void>;
}

/** Ymd -> DayKey домена. null, если дата некорректна. */
export function toDayKey(ymd: Ymd): DayKey | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (m === null) return null;
  return makeDay(Number(m[1]), Number(m[2]), Number(m[3]));
}

const EMPTY_VIEW: MoneyView = {
  balance: {
    cardLabel: '—',
    cardMinor: 0,
    savingsLabel: '—',
    savingsRubLabel: '—',
    savingsJpy: 0,
    savingsRubMinor: 0,
    jpyRateMicro: 640_000,
    debtLabel: '—',
    debtMinor: 0,
    debtHint: '',
    netLabel: '—',
    netMinor: 0,
    limitSpentLabel: '—',
    limitTotalLabel: '—',
    limitMinor: 0,
    spentMinor: 0,
    limitRatio: 0,
  },
  lastShift: { amountText: String(DEFAULT_SHIFT_MINOR / 100), hoursText: String(DEFAULT_HOURS) },
  events: [],
  recent: [],
  deadlines: [],
};

interface ShiftStat {
  readonly lastAmtMinor: number;
  readonly lastHours: number;
  readonly avgAmtMinor: number;
  readonly avgHourlyMinor: number;
  readonly recordedCount: number;
}

/** Последняя смена, средняя ₽/смена и реальная ставка ₽/час на основе живых Movement (с часами из events). */
function shiftStat(state: AppState): ShiftStat {
  const hoursByMvId = new Map<string, number>();
  for (const ev of Object.values(state.events)) {
    if (ev.type !== 'shift') continue;
    const mvId = typeof ev.data.movementId === 'string' ? ev.data.movementId : null;
    const h = Number(ev.data.hours);
    if (mvId !== null && Number.isFinite(h) && h > 0) {
      hoursByMvId.set(mvId, h);
    }
  }

  const shiftMoves = Object.values(state.movements)
    .filter((mv) => !mv.del && mv.kind === 'in' && mv.category === 'shift' && mv.baseAmt > 0)
    .sort((a, b) => b.day.localeCompare(a.day) || b.u.localeCompare(a.u));

  const lastMv = shiftMoves[0];
  const lastAmt = lastMv ? lastMv.baseAmt : 0;
  const lastHours = lastMv ? (hoursByMvId.get(lastMv.id) ?? DEFAULT_HOURS) : DEFAULT_HOURS;
  const safeLastAmt = Number.isFinite(lastAmt) && lastAmt > 0 ? lastAmt : DEFAULT_SHIFT_MINOR;
  const safeLastHours = Number.isFinite(lastHours) && lastHours > 0 ? lastHours : DEFAULT_HOURS;

  let sumAmtWithHours = 0;
  let sumHours = 0;
  let sumShiftAmtAll = 0;
  for (const mv of shiftMoves) {
    sumShiftAmtAll += mv.baseAmt;
    const h = hoursByMvId.get(mv.id);
    if (h !== undefined && h > 0) {
      sumAmtWithHours += mv.baseAmt;
      sumHours += h;
    }
  }

  const recordedCount = shiftMoves.length;
  const avgAmtMinor =
    recordedCount > 0 ? Math.round(sumShiftAmtAll / recordedCount) : DEFAULT_SHIFT_MINOR;
  const avgHourlyMinor =
    sumHours > 0 ? Math.round(sumAmtWithHours / sumHours) : Math.round(safeLastAmt / safeLastHours);

  return {
    lastAmtMinor: safeLastAmt,
    lastHours: safeLastHours,
    avgAmtMinor,
    avgHourlyMinor,
    recordedCount,
  };
}

export function signedMovement(mv: Movement): string {
  if (mv.kind === 'correction') {
    return formatMoney(mv.amt, mv.cur, { sign: true });
  }
  const sign =
    mv.kind === 'in' ? '+' : mv.kind === 'out' ? MINUS : mv.kind === 'transfer' ? '→ ' : '';
  return `${sign}${formatMoney(mv.amt, mv.cur)}`;
}

export function titleOfMovement(mv: Movement): string {
  return mv.note || CATEGORY_TITLES[mv.category];
}

function eventOf(mv: Movement): CalendarEvent | null {
  if (mv.kind === 'correction') return null;
  if (mv.kind === 'in' && mv.category === 'shift') {
    return { id: mv.id, day: mv.day, kind: 'shift', label: `Смена ${signedMovement(mv)}` };
  }
  if (mv.kind === 'in') {
    return { id: mv.id, day: mv.day, kind: 'income', label: `${titleOfMovement(mv)} ${signedMovement(mv)}` };
  }
  if (mv.kind === 'transfer') {
    return { id: mv.id, day: mv.day, kind: 'transfer', label: `${titleOfMovement(mv)} ${signedMovement(mv)}` };
  }
  return { id: mv.id, day: mv.day, kind: 'expense', label: `${titleOfMovement(mv)} ${signedMovement(mv)}` };
}

export function buildMoneyView(state: AppState, today: Ymd): MoneyView {
  const tot = totals(state);
  const stat = shiftStat(state);
  const limit = limitStatus(state, today.slice(0, 7));
  const balances = accountBalances(state);
  const jpyRateMicro = rateMicroFor(state.meta, 'JPY') ?? 0;

  const savingsAccount = Object.values(state.accounts).find((a) => !a.del && a.kind === 'savings');
  const savingsJpy =
    savingsAccount !== undefined && savingsAccount.cur === 'JPY'
      ? (balances.get(savingsAccount.id) ?? 0)
      : 0;
  const savingsLabel =
    savingsAccount === undefined
      ? formatMoney(tot.savings, 'RUB')
      : formatMoney(balances.get(savingsAccount.id) ?? 0, savingsAccount.cur);

  const uiData = readUiData(state);
  const unpaidDebts = uiData.debts.filter((d) => !d.paid);

  // Если в базе уже заведён график долгов (docs: 'debts'), остаток долга и чистый баланс
  // автоматически равны сумме неоплаченных платежей графика (единый источник истины).
  const hasDebtsSchedule = colDocs(state, 'debts').length > 0;
  const scheduledDebtMinor = unpaidDebts.reduce((sum, d) => sum + d.amtMinor, 0);
  const effectiveDebtMinor = hasDebtsSchedule ? scheduledDebtMinor : tot.debt;
  const effectiveNetMinor = tot.operating + tot.savings - effectiveDebtMinor;

  const shiftsLeft =
    effectiveDebtMinor > 0 ? Math.ceil(effectiveDebtMinor / stat.avgAmtMinor) : 0;

  const movements = Object.values(state.movements).filter((mv) => !mv.del);

  const events: CalendarEvent[] = [];
  for (const mv of movements) {
    const ev = eventOf(mv);
    if (ev !== null) events.push(ev);
  }

  for (const d of unpaidDebts) {
    events.push({
      id: `debt_${d.id}`,
      day: d.due,
      kind: 'deadline',
      label: `${d.title}: ${formatMoney(d.amtMinor, 'RUB')}`,
    });
  }

  const recent: RecentRow[] = [...movements]
    .sort((a, b) => b.day.localeCompare(a.day) || b.u.localeCompare(a.u))
    .slice(0, RECENT_COUNT)
    .map((mv) => ({
      id: mv.id,
      day: mv.day,
      label: titleOfMovement(mv),
      amountLabel: signedMovement(mv),
    }));

  const deadlines: DeadlineRow[] = [...unpaidDebts]
    .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      day: p.due,
      label: `${p.title} · ${formatMoney(p.amtMinor, 'RUB')}`,
    }));

  return {
    balance: {
      cardLabel: formatMoney(tot.operating, 'RUB'),
      cardMinor: tot.operating,
      savingsLabel,
      savingsRubLabel: formatMoney(tot.savings, 'RUB'),
      savingsJpy,
      savingsRubMinor: tot.savings,
      jpyRateMicro,
      debtLabel: formatMoney(effectiveDebtMinor, 'RUB'),
      debtMinor: effectiveDebtMinor,
      debtHint: shiftsLeft > 0 ? `~${shiftsLeft} см.` : '',
      netLabel: formatMoney(effectiveNetMinor, 'RUB'),
      netMinor: effectiveNetMinor,
      limitSpentLabel: formatMoney(limit.spent, 'RUB'),
      limitTotalLabel: formatMoney(limit.limit, 'RUB'),
      limitMinor: limit.limit,
      spentMinor: limit.spent,
      limitRatio: limit.ratio,
    },
    lastShift: {
      amountText: String(Math.round(stat.lastAmtMinor / 100)),
      hoursText: String(stat.lastHours),
      avgShiftMinor: stat.avgAmtMinor,
      avgHourlyMinor: stat.avgHourlyMinor,
      recordedCount: stat.recordedCount,
    },
    events,
    recent,
    deadlines,
  };
}

const fail = (message: string): CaptureResult => ({ ok: false, message });

function parseSignedMinor(input: string, cur: Currency): number | null {
  const clean = input.trim();
  if (clean === '') return null;
  const neg = clean.startsWith('-') || clean.startsWith(MINUS);
  const unsigned = clean.replace(/^[-−+]\s*/, '');
  const minor = parseMinor(unsigned, cur);
  if (minor === null) return null;
  return neg ? -minor : minor;
}

export function useMoney(today: Ymd): MoneyLive {
  const state = useLiveState();

  const reload = useCallback(async (): Promise<void> => {
    await reloadLive();
  }, []);

  const capture = useCallback(async (draft: MoneyDraft): Promise<CaptureResult> => {
    const day = toDayKey(draft.day);
    if (day === null) return fail('Дата не распознана.');
    const amtMinor = parseMinor(draft.amountText, 'RUB');
    if (amtMinor === null || amtMinor <= 0) return fail('Сумма: число больше нуля.');

    let message = '';
    const beforeIds = new Set(Object.keys(getState()?.movements ?? {}));
    try {
      await write(async (cur) => {
        switch (draft.kind) {
          case 'shift': {
            const hours = Number(draft.hoursText.replace(',', '.')) || 0;
            await addShift(cur, { amtMinor, hours, day, note: draft.note });
            message = `Смена ${formatMoney(amtMinor, 'RUB')} записана`;
            break;
          }
          case 'income':
            await addIncome(cur, { amtMinor, day, note: draft.note });
            message = `Доход ${formatMoney(amtMinor, 'RUB')} записан`;
            break;
          case 'expense':
            await addExpense(cur, {
              amtMinor,
              day,
              category: draft.category,
              note: draft.note.trim(),
            });
            message = `Расход ${formatMoney(amtMinor, 'RUB')} записан`;
            break;
          case 'repayment': {
            await addRepayment(cur, { amtMinor, day, note: draft.note });
            // Также уменьшаем ближайшие неоплаченные платежи в графике долгов, чтобы сумма графика сходилась
            const ui = readUiData(cur);
            if (ui.debts.some((d) => !d.paid)) {
              let leftToApply = amtMinor;
              const updatedDebts = ui.debts.map((d) => {
                if (d.paid || leftToApply <= 0) return d;
                if (leftToApply >= d.amtMinor) {
                  leftToApply -= d.amtMinor;
                  return { ...d, paid: true };
                }
                const rem = d.amtMinor - leftToApply;
                leftToApply = 0;
                return { ...d, amtMinor: rem };
              });
              const diff = computeUiDiff(cur, 'debts', updatedDebts, deviceId());
              if (diff.length > 0) await commitChange({ docs: diff });
            }
            message = `Платёж по долгу ${formatMoney(amtMinor, 'RUB')} записан`;
            break;
          }
          case 'transfer': {
            const toJpy =
              draft.toJpyText && draft.toJpyText.trim() !== ''
                ? parseMinor(draft.toJpyText, 'JPY')
                : null;
            await addSavingsTransfer(cur, { amtRubMinor: amtMinor, toJpy, day, note: draft.note });
            message = `В копилку переведено ${formatMoney(amtMinor, 'RUB')}`;
            break;
          }
        }
      });
    } catch (error: unknown) {
      return fail(`Не записалось: ${String(error)}`);
    }
    const afterState = getState();
    let movementId: string | undefined;
    if (afterState !== null) {
      const created = Object.values(afterState.movements)
        .filter((mv) => !mv.del && !beforeIds.has(mv.id))
        .sort((a, b) => b.u.localeCompare(a.u))[0];
      if (created !== undefined) movementId = created.id;
    }
    return {
      ok: true,
      message,
      ...(movementId !== undefined ? { movementId } : {}),
    };
  }, []);

  const reconcile = useCallback(
    async (accountId: RecordId, targetText: string, dayYmd: Ymd): Promise<CaptureResult> => {
      const day = toDayKey(dayYmd);
      if (day === null) return fail('Неверная дата.');
      try {
        let msg = 'Баланс уже совпадает';
        await write(async (cur) => {
          const acc = cur.accounts[accountId];
          if (!acc) throw new Error('Счёт не найден');
          const targetMinorRaw =
            acc.cur === 'JPY'
              ? parseMinor(targetText.replace(/^[-−+]\s*/, ''), 'JPY')
              : parseSignedMinor(targetText, acc.cur);
          if (targetMinorRaw === null) throw new Error('Введите корректную сумму');
          const targetMinor = acc.kind === 'liability' ? -Math.abs(targetMinorRaw) : targetMinorRaw;
          const delta = await reconcileAccount(cur, { accountId, targetMinor, day });
          // При ручной сверке долга синхронизируем также график платежей, если сумма отличается
          if (acc.kind === 'liability') {
            const desiredDebtMinor = Math.abs(targetMinor);
            const ui = readUiData(cur);
            const currentScheduled = ui.debts
              .filter((d) => !d.paid)
              .reduce((s, d) => s + d.amtMinor, 0);
            const scheduleDiff = desiredDebtMinor - currentScheduled;
            if (scheduleDiff !== 0) {
              let nextDebts = [...ui.debts];
              if (scheduleDiff > 0) {
                const parts = dayYmd.split('-');
                const deadlineLabel =
                  parts.length === 3
                    ? `до ${parts[2]}.${parts[1]}.${parts[0]}`
                    : `до ${dayYmd}`;
                nextDebts.push({
                  id: `debt_adj_${Date.now().toString(36)}`,
                  title: 'Корректировка остатка долга',
                  deadlineLabel,
                  due: dayYmd,
                  amtMinor: scheduleDiff,
                  paid: false,
                });
              } else {
                let toReduce = Math.abs(scheduleDiff);
                nextDebts = nextDebts.map((d) => {
                  if (d.paid || toReduce <= 0) return d;
                  if (toReduce >= d.amtMinor) {
                    toReduce -= d.amtMinor;
                    return { ...d, paid: true };
                  }
                  const rem = d.amtMinor - toReduce;
                  toReduce = 0;
                  return { ...d, amtMinor: rem };
                });
              }
              const diffDocs = computeUiDiff(cur, 'debts', nextDebts, deviceId());
              if (diffDocs.length > 0) await commitChange({ docs: diffDocs });
              msg = `Остаток долга сверен: ${formatMoney(desiredDebtMinor, 'RUB')}`;
            } else if (delta !== 0) {
              msg = `Сверка выполнена (${formatMoney(delta, acc.cur, { sign: true })})`;
            }
          } else if (delta !== 0) {
            msg = `Сверка выполнена (${formatMoney(delta, acc.cur, { sign: true })})`;
          }
        });
        return { ok: true, message: msg };
      } catch (e: unknown) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
    [],
  );

  const payDebt = useCallback(async (debt: DebtItem, dayYmd: Ymd): Promise<CaptureResult> => {
    const day = toDayKey(dayYmd);
    if (day === null) return fail('Неверная дата.');
    try {
      await write(async (cur) => {
        const ui = readUiData(cur);
        const nextDebts = ui.debts.map((d) => (d.id === debt.id ? { ...d, paid: true } : d));
        const docs = computeUiDiff(cur, 'debts', nextDebts, deviceId());
        const doc = docs[0];
        if (!doc) return;
        await payScheduledDebt(cur, {
          amtMinor: debt.amtMinor,
          day,
          title: debt.title,
          doc,
        });
      });
      return {
        ok: true,
        message: `Оплачено: ${debt.title} (${formatMoney(debt.amtMinor, 'RUB')})`,
      };
    } catch (e: unknown) {
      return fail(`Ошибка оплаты: ${String(e)}`);
    }
  }, []);

  const setJpyRate = useCallback(async (rateText: string, dayYmd: Ymd): Promise<CaptureResult> => {
    const day = toDayKey(dayYmd);
    if (day === null) return fail('Неверная дата.');
    const rateMicro = parseRateMicro(rateText);
    if (rateMicro === null || rateMicro <= 0) {
      return fail('Введите курс ₽ за 1 ¥ (например 0,64 или 0,75).');
    }
    try {
      await patchMeta({ rates: [{ cur: 'JPY', asOf: day, rateMicro }] });
      return { ok: true, message: `Курс обновлён: ${(rateMicro / 1_000_000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} ₽/¥` };
    } catch (e: unknown) {
      return fail(`Не удалось сохранить курс: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  const setMonthlyLimit = useCallback(async (limitText: string): Promise<CaptureResult> => {
    const minor = parseMinor(limitText, 'RUB');
    if (minor === null || minor <= 0) return fail('Введите лимит месяца больше 0 ₽.');
    try {
      await patchMeta({ monthlyExpenseLimit: minor });
      return { ok: true, message: `Лимит месяца: ${formatMoney(minor, 'RUB')}` };
    } catch (e: unknown) {
      return fail(`Не удалось сохранить лимит: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  const editMovement = useCallback(
    async (
      id: RecordId,
      patch: {
        amountText: string;
        toAmountText?: string;
        day: Ymd;
        note: string;
        category?: CategoryId;
      },
    ): Promise<CaptureResult> => {
      const day = toDayKey(patch.day);
      if (day === null) return fail('Неверная дата.');
      try {
        await write(async (cur) => {
          const mv = cur.movements[id];
          if (!mv) throw new Error('Запись не найдена');
          const amtMinor =
            mv.kind === 'correction'
              ? parseSignedMinor(patch.amountText, mv.cur)
              : parseMinor(patch.amountText, mv.cur);
          if (amtMinor === null || (mv.kind !== 'correction' && amtMinor <= 0)) {
            throw new Error('Сумма некорректна');
          }
          let toAmt: number | undefined;
          if (patch.toAmountText !== undefined && mv.kind === 'transfer' && mv.toAccountId) {
            const toAcc = cur.accounts[mv.toAccountId];
            if (toAcc && toAcc.cur !== mv.cur) {
              const trimmed = patch.toAmountText.trim();
              if (trimmed !== '') {
                const parsedTo = parseMinor(trimmed, toAcc.cur);
                if (parsedTo === null || parsedTo <= 0) {
                  throw new Error(`Сумма зачисления (${toAcc.cur}) некорректна`);
                }
                toAmt = parsedTo;
              }
            }
          }
          await updateMovement(cur, {
            id,
            amtMinor,
            ...(toAmt !== undefined ? { toAmt } : {}),
            day,
            note: patch.note,
            category: patch.category,
          });
        });
        return { ok: true, message: 'Запись обновлена' };
      } catch (e: unknown) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
    [],
  );

  const deleteMovement = useCallback(async (id: RecordId): Promise<void> => {
    await write(async (cur) => {
      await removeMovement(cur, id);
    });
  }, []);

  const view = useMemo(
    () => (state === null ? EMPTY_VIEW : buildMoneyView(state, today)),
    [state, today],
  );

  return useMemo(
    () => ({
      connected: state !== null,
      view,
      capture,
      state,
      reload,
      reconcile,
      payDebt,
      setJpyRate,
      setMonthlyLimit,
      editMovement,
      deleteMovement,
    }),
    [
      state,
      view,
      capture,
      reload,
      reconcile,
      payDebt,
      setJpyRate,
      setMonthlyLimit,
      editMovement,
      deleteMovement,
    ],
  );
}
