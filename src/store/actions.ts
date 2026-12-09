import { commitChange, commitMovement, touch } from './db';
import { deviceId } from './live';
import { localTimeZone, nowIso } from '../domain/time';
import { assertMinor, roundDivHalfAway, toBaseMinor } from '../domain/money';
import { accountBalances, rateMicroFor } from '../domain/selectors';
import { normalizeState, parseJsonWithLimit } from './schema';
import {
  CATEGORY_TITLES,
  type Account,
  type AppEvent,
  type AppState,
  type CategoryId,
  type DayKey,
  type DocRecord,
  type ExpenseCategoryId,
  type Movement,
  type RecordId,
} from '../domain/types';

const CARD = 'acc_card';
const SAVINGS = 'acc_copilka';
const DEBT = 'acc_debt';
const RUB_RATE = 1_000_000;

const noRefs: Movement['refs'] = {
  rule: undefined,
  item: undefined,
  container: undefined,
  account: undefined,
  movement: undefined,
  stage: undefined,
};

function newId(prefix: 'mov' | 'evt'): RecordId {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${uuid}`;
}

function account(state: AppState, id: RecordId): Account {
  const a = state.accounts[id];
  if (!a) throw new Error(`Нет счёта ${id}`);
  return a;
}

function checkAmount(minor: number): void {
  assertMinor(minor, 'сумма');
  if (minor <= 0) throw new Error('Сумма должна быть больше нуля');
}

export interface ShiftInput {
  amtMinor: number;
  hours: number;
  day: DayKey;
  note?: string;
}

/** Смена: доход на Общий счёт. Движение, счёт и событие пишутся одной транзакцией. */
export async function addShift(state: AppState, input: ShiftInput): Promise<void> {
  checkAmount(input.amtMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'in',
    amt: input.amtMinor,
    cur: 'RUB',
    baseAmt: input.amtMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: null,
    toAmt: null,
    category: 'shift',
    day: input.day,
    note: input.note?.trim() || 'Смена Ozon',
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'shift',
    refs: { ...noRefs, movement: id, account: CARD },
    data: { amt: input.amtMinor, hours: input.hours },
    by,
  };

  await commitMovement(movement, [touch(account(state, CARD), by)], event);
}

export interface IncomeInput {
  amtMinor: number;
  day: DayKey;
  note: string;
}

/** Прочий доход на Общий счёт (ЗП, премия, возврат и т.д.). */
export async function addIncome(state: AppState, input: IncomeInput): Promise<void> {
  checkAmount(input.amtMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'in',
    amt: input.amtMinor,
    cur: 'RUB',
    baseAmt: input.amtMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: null,
    toAmt: null,
    category: 'other-income',
    day: input.day,
    note: input.note.trim() || 'Доход',
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'income',
    refs: { ...noRefs, movement: id, account: CARD },
    data: { amt: input.amtMinor },
    by,
  };

  await commitMovement(movement, [touch(account(state, CARD), by)], event);
}

export interface RepaymentInput {
  amtMinor: number;
  day: DayKey;
  note?: string;
}

/** Погашение: перевод с Общего счёта на счёт долга. Долг уменьшается к нулю. */
export async function addRepayment(state: AppState, input: RepaymentInput): Promise<void> {
  checkAmount(input.amtMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'transfer',
    amt: input.amtMinor,
    cur: 'RUB',
    baseAmt: input.amtMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: DEBT,
    toAmt: input.amtMinor,
    category: 'debt-payment',
    day: input.day,
    note: input.note?.trim() || 'Погашение долга',
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'debt.paid',
    refs: { ...noRefs, movement: id, account: DEBT },
    data: { amt: input.amtMinor },
    by,
  };

  await commitMovement(
    movement,
    [touch(account(state, CARD), by), touch(account(state, DEBT), by)],
    event,
  );
}

/**
 * Отметка платежа из графика долгов «Оплачено»: списывает с Общего счёта на счёт Долга,
 * пишет движение в календарь и помечает сам платёж в docs одной транзакцией.
 */
export async function payScheduledDebt(
  state: AppState,
  input: { amtMinor: number; day: DayKey; title: string; doc: DocRecord },
): Promise<void> {
  checkAmount(input.amtMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'transfer',
    amt: input.amtMinor,
    cur: 'RUB',
    baseAmt: input.amtMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: DEBT,
    toAmt: input.amtMinor,
    category: 'debt-payment',
    day: input.day,
    note: input.title,
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'debt.paid',
    refs: { ...noRefs, movement: id, account: DEBT },
    data: { amt: input.amtMinor, title: input.title },
    by,
  };

  await commitChange({
    movements: [movement],
    accounts: [touch(account(state, CARD), by), touch(account(state, DEBT), by)],
    events: [event],
    docs: [input.doc],
  });
}

export interface TransferSavingsInput {
  amtRubMinor: number;
  toJpy?: number | null;
  /** Явный курс RUB за 1 JPY × 10⁶ (если не задан, берётся актуальный курс из state.meta). */
  rateMicro?: number | null;
  day: DayKey;
  note?: string;
}

/** Перевод с Общего счёта (RUB) в Копилку Япония (JPY) по актуальному курсу или с точной суммой в ¥. */
export async function addSavingsTransfer(
  state: AppState,
  input: TransferSavingsInput,
): Promise<void> {
  checkAmount(input.amtRubMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  let jpy: number;
  if (input.toJpy !== undefined && input.toJpy !== null) {
    const rounded = Math.round(input.toJpy);
    checkAmount(rounded);
    jpy = rounded;
  } else {
    const rateMicro = input.rateMicro ?? rateMicroFor(state.meta, 'JPY');
    if (rateMicro === null || !Number.isSafeInteger(rateMicro) || rateMicro <= 0) {
      throw new Error(
        'Не задан курс JPY → RUB. Укажите актуальный курс иены или введите сумму зачисления в ¥ вручную.',
      );
    }
    // amtRubMinor копеек → иен: jpy = round(amtRubMinor * 10^4 / rateMicro)
    const calcJpy = Number(
      roundDivHalfAway(BigInt(input.amtRubMinor) * 10_000n, BigInt(rateMicro)),
    );
    if (!Number.isSafeInteger(calcJpy) || calcJpy <= 0) {
      throw new Error('Сумма перевода слишком мала для зачисления в ¥ по текущему курсу');
    }
    jpy = calcJpy;
  }

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'transfer',
    amt: input.amtRubMinor,
    cur: 'RUB',
    baseAmt: input.amtRubMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: SAVINGS,
    toAmt: jpy,
    category: 'transfer',
    day: input.day,
    note: input.note?.trim() || '→ В копилку Японии',
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'transfer',
    refs: { ...noRefs, movement: id, account: SAVINGS },
    data: { amt: input.amtRubMinor, jpy },
    by,
  };

  await commitMovement(
    movement,
    [touch(account(state, CARD), by), touch(account(state, SAVINGS), by)],
    event,
  );
}

export interface ExpenseInput {
  amtMinor: number;
  day: DayKey;
  category: ExpenseCategoryId;
  note: string;
}

/** Расход с Общего счёта. */
export async function addExpense(state: AppState, input: ExpenseInput): Promise<void> {
  checkAmount(input.amtMinor);
  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'out',
    amt: input.amtMinor,
    cur: 'RUB',
    baseAmt: input.amtMinor,
    rateMicro: RUB_RATE,
    accountId: CARD,
    toAccountId: null,
    toAmt: null,
    category: input.category,
    day: input.day,
    note: input.note.trim() || CATEGORY_TITLES[input.category],
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'expense',
    refs: { ...noRefs, movement: id, account: CARD },
    data: { amt: input.amtMinor, category: input.category },
    by,
  };

  await commitMovement(movement, [touch(account(state, CARD), by)], event);
}

/** Сверка баланса счёта с фактическим значением через корректирующее движение (correction). */
export async function reconcileAccount(
  state: AppState,
  input: {
    accountId: RecordId;
    targetMinor: number;
    day: DayKey;
    note?: string;
    /** Явный курс валюты счёта к RUB × 10⁶ (если не задан, берётся из state.meta). */
    rateMicro?: number | null;
  },
): Promise<number> {
  assertMinor(input.targetMinor, 'целевой баланс');
  const acc = account(state, input.accountId);
  const current = accountBalances(state).get(acc.id) ?? acc.opening;
  const delta = input.targetMinor - current;
  if (delta === 0) return 0;

  const by = deviceId();
  const now = nowIso();
  const id = newId('mov');

  let rate: number;
  let baseAmt: number;
  if (acc.cur === 'RUB') {
    rate = RUB_RATE;
    baseAmt = delta;
  } else {
    const resolvedRate = input.rateMicro ?? rateMicroFor(state.meta, acc.cur);
    if (resolvedRate === null || !Number.isSafeInteger(resolvedRate) || resolvedRate <= 0) {
      throw new Error(
        `Не задан курс ${acc.cur} → RUB для сверки счёта «${acc.name}». Сначала укажите актуальный курс.`,
      );
    }
    rate = resolvedRate;
    baseAmt = toBaseMinor(delta, acc.cur, rate);
  }

  const movement: Movement = {
    id,
    v: 1,
    u: now,
    by,
    del: false,
    kind: 'correction',
    amt: delta,
    cur: acc.cur,
    baseAmt,
    rateMicro: rate,
    accountId: acc.id,
    toAccountId: null,
    toAmt: null,
    category: 'correction',
    day: input.day,
    note: input.note?.trim() || `Сверка счёта (${acc.name})`,
    refs: noRefs,
  };

  const event: AppEvent = {
    id: newId('evt'),
    t: now,
    tz: localTimeZone(),
    day: input.day,
    type: 'reconcile',
    refs: { ...noRefs, movement: id, account: acc.id },
    data: { delta, target: input.targetMinor },
    by,
  };

  await commitMovement(movement, [touch(acc, by)], event);
  return delta;
}

export interface UpdateMovementInput {
  id: RecordId;
  amtMinor?: number;
  day?: DayKey;
  note?: string;
  category?: CategoryId;
  toAmt?: number | null;
}

/**
 * Чистый расчёт обновлённой операции:
 * - пересчитывает `baseAmt` для валютных операций по сохранённому историческому `rateMicro`;
 * - для переводов поддерживает консистентность обеих сторон двойной записи (RUB→RUB и RUB→JPY).
 */
export function computeUpdatedMovement(
  state: AppState,
  prev: Movement,
  input: UpdateMovementInput,
  by: string,
): Movement {
  const amt = input.amtMinor ?? prev.amt;
  if (prev.kind === 'correction') assertMinor(amt, 'сумма');
  else checkAmount(amt);

  let rateMicro = prev.rateMicro;
  let baseAmt: number;
  if (prev.cur === 'RUB') {
    baseAmt = amt;
    rateMicro = prev.rateMicro ?? RUB_RATE;
  } else {
    const effectiveRate = prev.rateMicro ?? rateMicroFor(state.meta, prev.cur);
    if (effectiveRate === null || !Number.isSafeInteger(effectiveRate) || effectiveRate <= 0) {
      throw new Error(`Нет курса ${prev.cur} → RUB для пересчёта операции`);
    }
    rateMicro = effectiveRate;
    baseAmt = toBaseMinor(amt, prev.cur, effectiveRate);
  }

  let toAmt: number | null;
  if (prev.kind !== 'transfer') {
    toAmt = null;
  } else {
    const toAcc = prev.toAccountId ? state.accounts[prev.toAccountId] : undefined;
    const isCrossCurrency = toAcc !== undefined && toAcc.cur !== prev.cur;
    if (input.toAmt !== undefined) {
      if (input.toAmt !== null) checkAmount(input.toAmt);
      if (isCrossCurrency && input.toAmt === null) {
        throw new Error('Для валютного перевода нужно указать сумму зачисления');
      }
      toAmt = input.toAmt ?? amt;
    } else if (!isCrossCurrency) {
      toAmt = amt;
    } else if (amt === prev.amt) {
      toAmt = prev.toAmt;
    } else if (prev.amt > 0 && prev.toAmt !== null && prev.toAmt > 0) {
      // Сохраняем исходный кросс-курс перевода: toAmt' = round(amt' * prev.toAmt / prev.amt)
      const scaled = Number(roundDivHalfAway(BigInt(amt) * BigInt(prev.toAmt), BigInt(prev.amt)));
      if (!Number.isSafeInteger(scaled) || scaled <= 0) {
        throw new Error('Не удалось пересчитать сумму зачисления: укажите её явно');
      }
      toAmt = scaled;
    } else {
      throw new Error('Для изменения валютного перевода укажите сумму зачисления явно');
    }
  }

  return {
    ...touch(prev, by),
    amt,
    baseAmt,
    rateMicro,
    day: input.day ?? prev.day,
    note: input.note !== undefined ? input.note.trim() : prev.note,
    category: input.category ?? prev.category,
    toAmt,
  };
}

/** Редактирование существующей операции в журнале. */
export async function updateMovement(
  state: AppState,
  input: UpdateMovementInput,
): Promise<void> {
  const prev = state.movements[input.id];
  if (!prev || prev.del) throw new Error('Операция не найдена');
  const by = deviceId();
  const next = computeUpdatedMovement(state, prev, input, by);

  const touched: Account[] = [touch(account(state, prev.accountId), by)];
  if (prev.toAccountId && state.accounts[prev.toAccountId]) {
    touched.push(touch(account(state, prev.toAccountId), by));
  }
  await commitChange({ movements: [next], accounts: touched });
}

/** Мягкое удаление (tombstone) операции в журнале, чтобы удаление синхронизировалось через Gist. */
export async function removeMovement(state: AppState, id: RecordId): Promise<void> {
  const prev = state.movements[id];
  if (!prev || prev.del) return;
  const by = deviceId();
  const next: Movement = { ...touch(prev, by), del: true };
  const touched: Account[] = [touch(account(state, prev.accountId), by)];
  if (prev.toAccountId && state.accounts[prev.toAccountId]) {
    touched.push(touch(account(state, prev.toAccountId), by));
  }
  await commitChange({ movements: [next], accounts: touched });
}

/** Скачивает полное состояние как JSON (все финансы + все коллекции docs). */
export function downloadBackup(state: AppState, today: DayKey): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `jp-los-${today}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Разбирает файл копии (поддерживает схему 1 и схему 2 с полным набором docs).
 */
export function parseBackup(text: string): AppState {
  return normalizeState(parseJsonWithLimit(text, 'Файл копии'), 'Файл копии');
}
