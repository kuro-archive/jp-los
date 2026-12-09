import { useMemo, useState } from 'preact/hooks';
import { bnplItems } from '../../../data/finance';
import { computeCoeForecast, describeMovementFx } from '../../../domain/forecast';
import { formatMoney, parseMinor } from '../../../domain/money';
import {
  CATEGORY_TITLES,
  EXPENSE_CATEGORIES,
  type ExpenseCategoryId,
  type Movement,
} from '../../../domain/types';
import { Badge, Card, ProgressBar } from '../../system';
import { CardTitle } from '../CardTitle';
import { FinanceTrajectoryChart } from '../charts';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { DateField } from '../DateField';
import type { DebtItem, UiApi } from '../data';
import { formatShort } from '../dates';
import { IconEdit } from '../icons';
import type { CaptureCategory, Ymd } from '../model';
import { signedMovement, titleOfMovement, type MoneyLive } from '../money';
import { CategorySplitBar, ProgressRing, type SplitSegment } from '../widgets';
import {
  addDebtScheduleItem,
  addWish,
  patchSim,
  removeDebtScheduleItem,
  removeWish,
  sortDebtsByDue,
  toggleBnplLock,
  updateDebtScheduleItem,
} from '../ops';

type OpTab = 'shift' | 'income' | 'expense' | 'transfer';
type TransferDest = 'savings' | 'debt';

const CATEGORIES: ReadonlyArray<{ readonly id: CaptureCategory; readonly label: string }> = [
  { id: 'groceries', label: 'Продукты' },
  { id: 'food-out', label: 'Кафе' },
  { id: 'transport', label: 'Транспорт' },
  { id: 'health', label: 'Здоровье' },
  { id: 'other', label: 'Прочее' },
];

const QUARANTINE_MS = 72 * 3_600_000;

export interface FinanceScreenProps {
  readonly today: Ymd;
  readonly nowMs: number;
  readonly money: MoneyLive;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}

export function FinanceScreen({ today, nowMs, money, ui, onNotify }: FinanceScreenProps) {
  const { balance, lastShift } = money.view;
  const { data, set } = ui;

  // Сверка и курс
  const [reconcileOpen, setReconcileOpen] = useState<'card' | 'savings' | 'debt' | null>(null);
  const [reconcileVal, setReconcileVal] = useState('');
  const [rateOpen, setRateOpen] = useState(false);
  const [rateVal, setRateVal] = useState(() =>
    (balance.jpyRateMicro / 1_000_000).toFixed(4).replace(/0+$/, '').replace(/\.$/, ''),
  );
  const [limitOpen, setLimitOpen] = useState(false);
  const [limitVal, setLimitVal] = useState(() => String(Math.round(balance.limitMinor / 100)));

  // Форма операций
  const [tab, setTab] = useState<OpTab>('shift');
  const [transferDest, setTransferDest] = useState<TransferDest>('savings');
  const [amount, setAmount] = useState(lastShift.amountText);
  const [hours, setHours] = useState(lastShift.hoursText);
  const [toJpy, setToJpy] = useState('');
  const [category, setCategory] = useState<CaptureCategory>('groceries');
  const [note, setNote] = useState('');
  const [opDay, setOpDay] = useState<Ymd>(today);
  const [busy, setBusy] = useState(false);

  // Редактирование операции в журнале
  const [editId, setEditId] = useState<string | null>(null);
  const [editAmt, setEditAmt] = useState('');
  const [editToAmt, setEditToAmt] = useState('');
  const [editToAmtTouched, setEditToAmtTouched] = useState(false);
  const [editDay, setEditDay] = useState<Ymd>(today);
  const [editNote, setEditNote] = useState('');

  // Новый платёж и редактирование платежа по графику долгов
  const [showAddDebt, setShowAddDebt] = useState(false);
  const [newDebtTitle, setNewDebtTitle] = useState('');
  const [newDebtDue, setNewDebtDue] = useState<Ymd>(today);
  const [newDebtAmt, setNewDebtAmt] = useState('');
  const [editDebtId, setEditDebtId] = useState<string | null>(null);
  const [editDebtTitle, setEditDebtTitle] = useState('');
  const [editDebtDue, setEditDebtDue] = useState<Ymd>(today);
  const [editDebtAmt, setEditDebtAmt] = useState('');

  // Карантин 72ч
  const [wishText, setWishText] = useState('');
  const [wishPrice, setWishPrice] = useState('');

  const pickTab = (next: OpTab): void => {
    setTab(next);
    if (next === 'shift') setAmount(lastShift.amountText);
    else setAmount('');
    setNote('');
  };

  const quickToSavings = (): void => {
    setTab('transfer');
    setTransferDest('savings');
    setAmount('');
    document.getElementById('fin-op-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const submitOp = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      let res;
      if (tab === 'shift') {
        res = await money.capture({
          kind: 'shift',
          day: opDay,
          amountText: amount,
          hoursText: hours,
          note: note.trim() || undefined,
        });
      } else if (tab === 'income') {
        res = await money.capture({
          kind: 'income',
          day: opDay,
          amountText: amount,
          note: note.trim() || 'Поступление',
        });
      } else if (tab === 'expense') {
        res = await money.capture({
          kind: 'expense',
          day: opDay,
          amountText: amount,
          category,
          note: note.trim(),
        });
      } else if (transferDest === 'savings') {
        res = await money.capture({
          kind: 'transfer',
          day: opDay,
          amountText: amount,
          toJpyText: toJpy,
          note: note.trim() || undefined,
        });
      } else {
        res = await money.capture({
          kind: 'repayment',
          day: opDay,
          amountText: amount,
          note: note.trim() || undefined,
        });
      }
      if (res.ok) {
        onNotify(res.message);
        if (tab !== 'shift') setAmount('');
        setToJpy('');
        setNote('');
      } else {
        onNotify(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const submitReconcile = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (!reconcileOpen) return;
    const accId =
      reconcileOpen === 'card'
        ? 'acc_card'
        : reconcileOpen === 'savings'
          ? 'acc_copilka'
          : 'acc_debt';
    const res = await money.reconcile(accId, reconcileVal, today);
    onNotify(res.message);
    if (res.ok) {
      setReconcileOpen(null);
      setReconcileVal('');
    }
  };

  const submitRate = async (e: Event): Promise<void> => {
    e.preventDefault();
    const res = await money.setJpyRate(rateVal, today);
    onNotify(res.message);
    if (res.ok) {
      const parsedFx = Number(rateVal.trim().replace(',', '.'));
      if (Number.isFinite(parsedFx) && parsedFx > 0) {
        patchSim(set, { fxRate: parsedFx });
      }
      setRateOpen(false);
    }
  };

  const submitLimit = async (e: Event): Promise<void> => {
    e.preventDefault();
    const res = await money.setMonthlyLimit(limitVal);
    onNotify(res.message);
    if (res.ok) setLimitOpen(false);
  };

  const allMovements = useMemo<Movement[]>(() => {
    if (!money.state) return [];
    return Object.values(money.state.movements)
      .filter((m) => !m.del)
      .sort((a, b) => b.day.localeCompare(a.day) || b.u.localeCompare(a.u));
  }, [money.state]);

  // Расходы текущего месяца по категориям
  const monthPrefix = today.slice(0, 7);
  const categoryBreakdown = useMemo(() => {
    const sums: Record<ExpenseCategoryId, number> = {
      groceries: 0,
      'food-out': 0,
      transport: 0,
      health: 0,
      other: 0,
    };
    for (const m of allMovements) {
      if (m.kind === 'out' && m.day.startsWith(monthPrefix)) {
        const cat = (EXPENSE_CATEGORIES as readonly string[]).includes(m.category)
          ? (m.category as ExpenseCategoryId)
          : 'other';
        sums[cat] += m.baseAmt;
      }
    }
    return EXPENSE_CATEGORIES.map((c) => ({
      id: c,
      title: CATEGORY_TITLES[c],
      minor: sums[c],
    })).filter((x) => x.minor > 0);
  }, [allMovements, monthPrefix]);

  const categorySegments = useMemo<readonly SplitSegment[]>(() => {
    const palette: Record<ExpenseCategoryId, string> = {
      groceries: '#7DA88B',
      'food-out': '#C89B6A',
      transport: '#8FA7B8',
      health: '#D4A85E',
      other: '#9A8FB8',
    };
    return categoryBreakdown.map((item) => ({
      id: item.id,
      label: item.title,
      value: item.minor,
      valueLabel: formatMoney(item.minor, 'RUB'),
      color: palette[item.id] ?? '#C89B6A',
    }));
  }, [categoryBreakdown]);

  const startEditMov = (mv: Movement): void => {
    setEditId(mv.id);
    const scale = mv.cur === 'JPY' ? 1 : 100;
    setEditAmt(String(mv.amt / scale).replace('.', ','));
    const toAcc = mv.toAccountId ? money.state?.accounts[mv.toAccountId] : undefined;
    if (mv.kind === 'transfer' && toAcc && toAcc.cur !== mv.cur && mv.toAmt !== null) {
      const toScale = toAcc.cur === 'JPY' ? 1 : 100;
      setEditToAmt(String(mv.toAmt / toScale).replace('.', ','));
    } else {
      setEditToAmt('');
    }
    setEditToAmtTouched(false);
    setEditDay(mv.day);
    setEditNote(mv.note);
  };

  const saveEditMov = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (!editId) return;
    const res = await money.editMovement(editId, {
      amountText: editAmt,
      ...(editToAmtTouched ? { toAmountText: editToAmt } : {}),
      day: editDay,
      note: editNote,
    });
    onNotify(res.message);
    if (res.ok) setEditId(null);
  };

  const handlePayDebt = async (d: DebtItem): Promise<void> => {
    const res = await money.payDebt(d, today);
    onNotify(res.message);
  };

  const submitNewDebt = (e: Event): void => {
    e.preventDefault();
    const minor = parseMinor(newDebtAmt, 'RUB');
    if (!newDebtTitle.trim() || minor === null || minor <= 0) {
      onNotify('Укажите название и сумму платежа');
      return;
    }
    addDebtScheduleItem(set, newDebtTitle, newDebtDue, minor);
    setNewDebtTitle('');
    setNewDebtAmt('');
    setShowAddDebt(false);
    onNotify('Платёж добавлен · остаток долга пересчитан');
  };

  const startEditDebt = (d: DebtItem): void => {
    setEditDebtId(d.id);
    setEditDebtTitle(d.title);
    setEditDebtDue(d.due);
    setEditDebtAmt(String(d.amtMinor / 100).replace('.', ','));
  };

  const saveEditDebt = (e: Event): void => {
    e.preventDefault();
    if (!editDebtId) return;
    const minor = parseMinor(editDebtAmt, 'RUB');
    if (!editDebtTitle.trim() || minor === null || minor <= 0) {
      onNotify('Укажите название и сумму платежа');
      return;
    }
    updateDebtScheduleItem(set, editDebtId, {
      title: editDebtTitle,
      due: editDebtDue,
      amtMinor: minor,
    });
    setEditDebtId(null);
    onNotify('Платёж обновлён · остаток долга пересчитан');
  };

  const sortedDebts = useMemo(() => sortDebtsByDue(data.debts), [data.debts]);

  const submitWish = (e: Event): void => {
    e.preventDefault();
    if (!wishText.trim()) return;
    addWish(set, wishText, wishPrice);
    setWishText('');
    setWishPrice('');
    onNotify('Хотелка отправлена в карантин на 72 часа');
  };

  // Единый курс ₽/¥ (мета счёта Копилки — источник истины для симулятора и конвертации)
  const unifiedFx = useMemo(() => {
    const metaFx = balance.jpyRateMicro / 1_000_000;
    return metaFx > 0 ? metaFx : data.sim.fxRate > 0 ? data.sim.fxRate : 0.75;
  }, [balance.jpyRateMicro, data.sim.fxRate]);

  // Расчёт симулятора накоплений
  const simCalc = useMemo(() => {
    const { monthlySaveRub, startMonths, housing } = data.sim;
    const safeFx = unifiedFx;
    const totRub = startMonths * monthlySaveRub;
    const totJpy = Math.floor(totRub / safeFx) + balance.savingsJpy;
    const coeMonths = Math.min(startMonths, 13);
    const coeJpy = Math.floor((coeMonths * monthlySaveRub) / safeFx) + balance.savingsJpy;
    const coePct = Math.round((coeJpy / 2_000_000) * 100);
    const afterFlightJpy = Math.floor((totRub - 135_000) / safeFx) + balance.savingsJpy;
    const share = housing === 'share';
    const cities = [
      { name: 'Токио', tuition: 920_000, setup: share ? 100_000 : 435_000, burn: share ? 125_000 : 155_000 },
      { name: 'Осака', tuition: 880_000, setup: share ? 100_000 : 300_000, burn: share ? 105_000 : 125_000 },
      { name: 'Фукуока', tuition: 840_000, setup: share ? 95_000 : 250_000, burn: share ? 95_000 : 110_000 },
      { name: 'Саппоро', tuition: 850_000, setup: share ? 90_000 : 200_000, burn: share ? 88_000 : 100_000 },
    ].map((c) => {
      const net = afterFlightJpy - c.tuition - c.setup;
      return { name: c.name, net, runway: Math.max(0, Math.round((net / c.burn) * 10) / 10) };
    });
    return { totRub, totJpy, coeJpy, coePct, cities };
  }, [data.sim, unifiedFx, balance.savingsJpy]);

  const jpyPreview = useMemo(() => {
    const rubMinor = parseMinor(amount, 'RUB');
    if (rubMinor === null || rubMinor <= 0 || balance.jpyRateMicro <= 0) return 0;
    return Math.round((rubMinor * 10_000) / balance.jpyRateMicro);
  }, [amount, balance.jpyRateMicro]);

  const rateHuman =
    balance.jpyRateMicro > 0
      ? (balance.jpyRateMicro / 1_000_000)
          .toFixed(4)
          .replace(/0+$/, '')
          .replace(/\.$/, '')
          .replace('.', ',')
      : '—';

  const paidDebtsCount = data.debts.filter((d) => d.paid).length;
  const debtsPct =
    data.debts.length > 0 ? Math.round((paidDebtsCount / data.debts.length) * 100) : 0;
  const coeGoalPct = Math.min(100, Math.round((balance.savingsJpy / 2_000_000) * 100));
  const locksPct = Math.round((data.bnplLocks.length / Math.max(1, bnplItems.length)) * 100);
  const monthsRangePct = Math.round(((data.sim.startMonths - 10) / 9) * 100);
  const fxRangePct = Math.round(
    ((Math.min(85, Math.max(50, Math.round(unifiedFx * 100))) - 50) / 35) * 100,
  );
  const avgShiftLabel = formatMoney(lastShift.avgShiftMinor ?? 500_000, 'RUB');
  const avgHourlyLabel = formatMoney(lastShift.avgHourlyMinor ?? 41_667, 'RUB');

  const coeForecast = useMemo(
    () =>
      computeCoeForecast({
        today,
        savingsJpy: balance.savingsJpy,
        targetJpy: 2_000_000,
        debtMinor: balance.debtMinor,
        debts: data.debts,
        movements: money.state?.movements ?? {},
        simMonthlySaveRub: data.sim.monthlySaveRub,
        fxRate: unifiedFx,
      }),
    [
      today,
      balance.savingsJpy,
      balance.debtMinor,
      data.debts,
      money.state?.movements,
      data.sim.monthlySaveRub,
      unifiedFx,
    ],
  );

  return (
    <div class="d-stack">
      {/* Верхняя сводка: 4 KPI-карточки */}
      <div class="d-kpi-grid">
        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Общий счёт</span>
            <button
              type="button"
              class="d-link-btn d-link-btn--ico"
              onClick={() => {
                setReconcileOpen(reconcileOpen === 'card' ? null : 'card');
                setReconcileVal(String(Math.round(balance.cardMinor / 100)));
              }}
            >
              <span>Сверить</span>
              <IconEdit size={12} />
            </button>
          </div>
          <div class="d-kpi__val d-num">{balance.cardLabel}</div>
          <div class="d-kpi__sub">Операционный кэш и карта</div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Копилка Япония</span>
            <div class="d-kpi__btns">
              <button
                type="button"
                class="d-link-btn d-num d-nowrap"
                onClick={() => setRateOpen((v) => !v)}
              >
                {rateHuman} ₽/¥
              </button>
              <button type="button" class="d-link-btn d-link-btn--mint d-nowrap" onClick={quickToSavings}>
                → В копилку
              </button>
            </div>
          </div>
          <div class="d-kpi__ring-row">
            <div class="d-kpi__ring-info">
              <div class="d-kpi__val d-num is-acc">{balance.savingsLabel}</div>
              <div class="d-kpi__sub d-num">
                ≈ {balance.savingsRubLabel} · цель CoE ¥2M
              </div>
            </div>
            <ProgressRing
              value={balance.savingsJpy}
              max={2_000_000}
              size={44}
              strokeWidth={4}
              tone={coeGoalPct >= 100 ? 'pos' : 'acc'}
              label="Копилка CoE ¥2M"
            />
          </div>
          <div class="d-thin-bar" aria-hidden="true">
            <span
              class={coeGoalPct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
              style={{ width: `${coeGoalPct}%` }}
            />
          </div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Остаток долга</span>
            <button
              type="button"
              class="d-link-btn d-link-btn--ico"
              onClick={() => {
                setReconcileOpen(reconcileOpen === 'debt' ? null : 'debt');
                setReconcileVal(String(Math.round(balance.debtMinor / 100)));
              }}
            >
              <span>Сверить</span>
              <IconEdit size={12} />
            </button>
          </div>
          <div
            class={
              balance.debtMinor > 0 ? 'd-kpi__val d-num is-neg' : 'd-kpi__val d-num is-pos'
            }
          >
            {balance.debtLabel}
          </div>
          <div class="d-kpi__sub">
            Т-Банк + рассрочки {balance.debtHint ? `· ${balance.debtHint}` : ''}
          </div>
          <div class="d-thin-bar" aria-hidden="true">
            <span class="d-thin-bar__fill is-done" style={{ width: `${debtsPct}%` }} />
          </div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Чистый баланс</span>
            <span class="d-kpi__tag d-num">Счёт + Копилка − Долг</span>
          </div>
          <div class={balance.netMinor >= 0 ? 'd-kpi__val d-num is-pos' : 'd-kpi__val d-num is-neg'}>
            {balance.netLabel}
          </div>
          <div class="d-kpi__sub d-num">
            {lastShift.recordedCount && lastShift.recordedCount > 0
              ? `${avgHourlyLabel}/ч · ср. смена ${avgShiftLabel} (${lastShift.recordedCount})`
              : `Ставка ~${avgHourlyLabel}/ч · ср. смена ${avgShiftLabel}`}
          </div>
        </section>
      </div>

      {/* Всплывающие инлайн-панели сверки и курса */}
      {reconcileOpen !== null ? (
        <form class="d-card d-inline-bar" onSubmit={submitReconcile}>
          <span class="d-inline-bar__title">
            Сверка ({reconcileOpen === 'card' ? 'Общий счёт, ₽' : reconcileOpen === 'debt' ? 'Точный остаток долга, ₽' : 'Копилка, ¥'}):
          </span>
          <input
            class="d-input d-input--compact d-num"
            type="text"
            inputMode="decimal"
            autoFocus
            value={reconcileVal}
            onInput={(e) => setReconcileVal(e.currentTarget.value)}
          />
          <button type="submit" class="d-btn d-btn--sm d-btn--primary">
            Применить
          </button>
          <button type="button" class="d-btn d-btn--sm" onClick={() => setReconcileOpen(null)}>
            Отмена
          </button>
        </form>
      ) : null}

      {rateOpen ? (
        <form class="d-card d-inline-bar" onSubmit={submitRate}>
          <span class="d-inline-bar__title">Курс иены (₽ за 1 ¥, например 0,64):</span>
          <input
            class="d-input d-input--compact d-num"
            type="text"
            inputMode="decimal"
            autoFocus
            value={rateVal}
            onInput={(e) => setRateVal(e.currentTarget.value)}
          />
          <button type="submit" class="d-btn d-btn--sm d-btn--primary">
            Сохранить курс
          </button>
          <button type="button" class="d-btn d-btn--sm" onClick={() => setRateOpen(false)}>
            Отмена
          </button>
        </form>
      ) : null}

      {/* Прогноз закрытия цели CoE ¥2 000 000 */}
      <Card as="section" padding="md" aria-label="Прогноз цели CoE ¥2 000 000">
        <div class="d-row-between d-mb-8" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <CardTitle mark="標" text="Цель CoE · ¥2 000 000" extra="d-mb-0" />
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Badge
              size="sm"
              mono
              tone={
                coeForecast.basis === 'achieved'
                  ? 'positive'
                  : coeForecast.onTimeForDeparture
                    ? 'accent'
                    : 'warning'
              }
            >
              {coeForecast.basis === 'achieved'
                ? 'Выполнено ✓'
                : coeForecast.basis === 'actual'
                  ? 'По факту 90 дн.'
                  : coeForecast.basis === 'planned'
                    ? 'По плану симулятора'
                    : 'Ожидает пополнений'}
            </Badge>
            <button
              type="button"
              class="d-link-btn d-link-btn--mint"
              onClick={quickToSavings}
            >
              → Пополнить копилку
            </button>
          </div>
        </div>

        <p style={{ fontWeight: 600, fontSize: '15px', marginBottom: '10px', color: 'var(--text-primary)' }}>
          {coeForecast.headline}
        </p>

        <ProgressBar
          value={balance.savingsJpy}
          max={2_000_000}
          size="md"
          tone={
            coeForecast.progressPct >= 100
              ? 'positive'
              : coeForecast.onTimeForDeparture
                ? 'accent'
                : 'warning'
          }
          label="Накоплено на визу CoE"
          valueLabel={`¥${balance.savingsJpy.toLocaleString('ru-RU')} / ¥2 000 000 (${coeForecast.progressPct}%)`}
        />

        <p class="d-muted-sm d-num d-mt-8">{coeForecast.subline}</p>
      </Card>

      {/* Полноширинный график траектории CoE ¥2M и погашения долга */}
      <FinanceTrajectoryChart
        today={today}
        savingsJpy={balance.savingsJpy}
        debtMinor={balance.debtMinor}
        debts={data.debts}
        sim={data.sim}
        fxRate={unifiedFx}
      />

      {/* Двухколоночная сетка */}
      <div class="d-screen__grid">
        {/* Левая колонка: операции, лимит месяца, лог */}
        <div class="d-stack">
          <section class="d-card" id="fin-op-form">
            <CardTitle mark="記" text="Записать операцию" />
            <div class="d-chips d-chips--4" role="group" aria-label="Тип операции">
              <button
                type="button"
                class={tab === 'shift' ? 'd-chip is-on' : 'd-chip'}
                onClick={() => pickTab('shift')}
              >
                + Смена
              </button>
              <button
                type="button"
                class={tab === 'income' ? 'd-chip is-on' : 'd-chip'}
                onClick={() => pickTab('income')}
              >
                + Доход
              </button>
              <button
                type="button"
                class={tab === 'expense' ? 'd-chip is-on' : 'd-chip'}
                onClick={() => pickTab('expense')}
              >
                − Расход
              </button>
              <button
                type="button"
                class={tab === 'transfer' ? 'd-chip is-on' : 'd-chip'}
                onClick={() => pickTab('transfer')}
              >
                → Перевод
              </button>
            </div>

            <form class="d-form d-form--col d-mt-12" onSubmit={submitOp}>
              {tab === 'transfer' ? (
                <div class="d-seg d-seg--wide">
                  <button
                    type="button"
                    class={transferDest === 'savings' ? 'is-on' : ''}
                    onClick={() => setTransferDest('savings')}
                  >
                    → В копилку (¥)
                  </button>
                  <button
                    type="button"
                    class={transferDest === 'debt' ? 'is-on' : ''}
                    onClick={() => setTransferDest('debt')}
                  >
                    → В погашение долга
                  </button>
                </div>
              ) : null}

              <div class="d-grid-2">
                <label class="d-field d-mb-0">
                  <span class="d-field__label">Сумма, ₽</span>
                  <input
                    class="d-input d-num"
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={amount}
                    onInput={(e) => setAmount(e.currentTarget.value)}
                  />
                </label>

                {tab === 'shift' ? (
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Часы смены</span>
                    <input
                      class="d-input d-num"
                      type="text"
                      inputMode="decimal"
                      value={hours}
                      onInput={(e) => setHours(e.currentTarget.value)}
                    />
                  </label>
                ) : tab === 'transfer' && transferDest === 'savings' ? (
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">
                      Зачислить ¥ (авто: {jpyPreview > 0 ? `¥${jpyPreview.toLocaleString('ru-RU')}` : 'по курсу'})
                    </span>
                    <input
                      class="d-input d-num"
                      type="text"
                      inputMode="numeric"
                      placeholder={jpyPreview > 0 ? String(jpyPreview) : 'По курсу'}
                      value={toJpy}
                      onInput={(e) => setToJpy(e.currentTarget.value)}
                    />
                  </label>
                ) : (
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Подпись / заметка</span>
                    <input
                      class="d-input"
                      type="text"
                      maxLength={80}
                      placeholder={tab === 'income' ? 'ЗП, аванс, возврат' : 'Описание'}
                      value={note}
                      onInput={(e) => setNote(e.currentTarget.value)}
                    />
                  </label>
                )}
              </div>

              {tab === 'expense' ? (
                <div>
                  <span class="d-field__label">Категория</span>
                  <div class="d-cats">
                    {CATEGORIES.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        class={category === c.id ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                        onClick={() => setCategory(c.id)}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {(tab === 'shift' || (tab === 'transfer' && transferDest === 'savings')) ? (
                <label class="d-field d-mb-0">
                  <span class="d-field__label">Заметка (необязательно)</span>
                  <input
                    class="d-input d-input--compact"
                    type="text"
                    maxLength={80}
                    placeholder={tab === 'shift' ? 'Смена Ozon' : '→ В копилку Японии'}
                    value={note}
                    onInput={(e) => setNote(e.currentTarget.value)}
                  />
                </label>
              ) : null}

              <div>
                <span class="d-field__label">Дата операции</span>
                <DateField
                  value={opDay}
                  today={today}
                  max={today}
                  quickYesterday
                  onChange={(v) => {
                    if (v !== '') setOpDay(v);
                  }}
                />
              </div>

              <button type="submit" class="d-btn d-btn--primary" disabled={busy}>
                Записать в журнал
              </button>
            </form>
          </section>

          <section class="d-card">
            <CardTitle
              mark="限"
              text="Лимит месяца и категории"
              aside={`${balance.limitSpentLabel} / ${balance.limitTotalLabel}`}
            />
            <ProgressBar
              value={balance.spentMinor}
              max={Math.max(1, balance.limitMinor)}
              tone="auto"
              autoMode="budget"
              size="md"
            />

            <div class="d-row-between d-mt-10">
              <span class="d-muted-sm">
                Остаток лимита:{' '}
                <strong class="d-num">
                  {formatMoney(Math.max(0, balance.limitMinor - balance.spentMinor), 'RUB')}
                </strong>
              </span>
              <button
                type="button"
                class="d-link-btn d-link-btn--ico"
                onClick={() => {
                  setLimitOpen((v) => !v);
                  setLimitVal(String(Math.round(balance.limitMinor / 100)));
                }}
              >
                <span>Изменить лимит</span>
                <IconEdit size={12} />
              </button>
            </div>

            {limitOpen ? (
              <form class="d-inline-bar d-mt-10" onSubmit={submitLimit}>
                <input
                  class="d-input d-input--compact d-num"
                  type="text"
                  inputMode="numeric"
                  value={limitVal}
                  onInput={(e) => setLimitVal(e.currentTarget.value)}
                />
                <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                  ОК
                </button>
              </form>
            ) : null}

            {categoryBreakdown.length === 0 ? (
              <div class="d-mt-12">
                <CategorySplitBar
                  segments={categorySegments}
                  emptyText="Расходов в этом месяце пока нет — сегментированная полоса заполнится после первой записи."
                />
              </div>
            ) : (
              <>
                <div class="d-mt-12">
                  <CategorySplitBar segments={categorySegments} />
                </div>
                <ul class="d-list d-mt-10">
                  {categoryBreakdown.map((item) => (
                    <li key={item.id} class="d-list__row">
                      <span>{item.title}</span>
                      <span class="d-num">{formatMoney(item.minor, 'RUB')}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section class="d-card">
            <CardTitle mark="録" text="Журнал операций" aside={`${allMovements.length}`} />
            {allMovements.length === 0 ? (
              <p class="d-empty">Операций пока нет.</p>
            ) : (
              <ul class="d-list d-scroll-list">
                {allMovements.map((mv) => {
                  const accountsMap = money.state?.accounts ?? {};
                  const fxInfo = describeMovementFx(mv, accountsMap);

                  return (
                    <li key={mv.id} class="d-log-item">
                      {editId === mv.id ? (
                        <form class="d-log-edit" onSubmit={saveEditMov}>
                          <div class="d-grid-2">
                            <label class="d-field d-mb-0">
                              <span class="d-field__label">
                                {fxInfo.isCrossCurrencyTransfer
                                  ? `Списание (${fxInfo.fromAccountName}, ${fxInfo.fromCurrency})`
                                  : `Сумма (${fxInfo.fromAccountName}, ${fxInfo.fromCurrency})`}
                              </span>
                              <input
                                class="d-input d-input--compact d-num"
                                type="text"
                                inputMode="decimal"
                                value={editAmt}
                                onInput={(e) => setEditAmt(e.currentTarget.value)}
                              />
                            </label>
                            <div class="d-field d-mb-0">
                              <span class="d-field__label">Дата операции</span>
                              <DateField
                                value={editDay}
                                today={today}
                                onChange={(v) => {
                                  if (v !== '') setEditDay(v);
                                }}
                              />
                            </div>
                          </div>

                          {(() => {
                            if (!fxInfo.isCrossCurrencyTransfer || fxInfo.toCurrency === null) {
                              if (fxInfo.isForeignDirect) {
                                return (
                                  <div class="qc-fx-preview">
                                    <span>
                                      Курс валюты:{' '}
                                      <strong>{fxInfo.rateBadgeText ?? 'по курсу дня'}</strong>
                                    </span>
                                    <span>RUB-эквивалент в базе обновится автоматически</span>
                                  </div>
                                );
                              }
                              return null;
                            }

                            const toCur = fxInfo.toCurrency;
                            const newFromMinor = parseMinor(editAmt, mv.cur);
                            const toScale = toCur === 'JPY' ? 1 : 100;
                            const proportionalToMinor =
                              newFromMinor !== null &&
                              newFromMinor > 0 &&
                              mv.amt > 0 &&
                              mv.toAmt !== null
                                ? Math.round((mv.toAmt * newFromMinor) / mv.amt)
                                : null;
                            const autoToDisplay =
                              proportionalToMinor !== null && proportionalToMinor > 0
                                ? String(proportionalToMinor / toScale).replace('.', ',')
                                : '';
                            const displayedToVal = editToAmtTouched ? editToAmt : autoToDisplay;
                            const effectiveToMinor = parseMinor(displayedToVal, toCur);
                            const fromMajor =
                              newFromMinor !== null ? newFromMinor / (mv.cur === 'JPY' ? 1 : 100) : 0;
                            const toMajor =
                              effectiveToMinor !== null ? effectiveToMinor / toScale : 0;
                            const liveRateStr =
                              fromMajor > 0 && toMajor > 0
                                ? (mv.cur === 'RUB' ? fromMajor / toMajor : toMajor / fromMajor)
                                    .toFixed(4)
                                    .replace(/0+$/, '')
                                    .replace(/\.$/, '')
                                    .replace('.', ',')
                                : null;

                            return (
                              <>
                                <label class="d-field d-mb-0">
                                  <span class="d-field__label">
                                    Зачисление ({fxInfo.toAccountName}, {toCur})
                                    {editToAmtTouched ? (
                                      <button
                                        type="button"
                                        class="d-link-btn"
                                        style={{ marginLeft: '8px' }}
                                        onClick={() => {
                                          setEditToAmtTouched(false);
                                          setEditToAmt(autoToDisplay);
                                        }}
                                      >
                                        Авто по курсу
                                      </button>
                                    ) : null}
                                  </span>
                                  <input
                                    class="d-input d-input--compact d-num"
                                    type="text"
                                    inputMode="decimal"
                                    value={displayedToVal}
                                    placeholder={`Сумма в ${toCur}`}
                                    onInput={(e) => {
                                      setEditToAmt(e.currentTarget.value);
                                      setEditToAmtTouched(true);
                                    }}
                                  />
                                </label>
                                <div class="qc-fx-preview">
                                  <span>
                                    Курс перевода:{' '}
                                    <strong>
                                      {liveRateStr !== null
                                        ? `${liveRateStr} ₽/${toCur === 'JPY' ? '¥' : toCur}`
                                        : (fxInfo.rateBadgeText ?? '—')}
                                    </strong>
                                  </span>
                                  <span>Обе стороны перевода обновятся синхронно</span>
                                </div>
                              </>
                            );
                          })()}

                          <label class="d-field d-mb-0">
                            <span class="d-field__label">Комментарий</span>
                            <input
                              class="d-input d-input--compact"
                              type="text"
                              value={editNote}
                              placeholder="Подпись"
                              onInput={(e) => setEditNote(e.currentTarget.value)}
                            />
                          </label>
                          <div class="d-row-end">
                            <button
                              type="button"
                              class="d-btn d-btn--sm"
                              onClick={() => setEditId(null)}
                            >
                              Отмена
                            </button>
                            <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                              Сохранить
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div class="d-log-row">
                          <span class="d-list__sub d-num">{formatShort(mv.day)}</span>
                          <span class="d-log-row__title">
                            <span>{titleOfMovement(mv)}</span>
                            {fxInfo.secondaryAmountText !== null ? (
                              <span class="d-muted-sm d-num" style={{ marginLeft: '6px' }}>
                                ({fxInfo.secondaryAmountText})
                              </span>
                            ) : null}
                            {fxInfo.rateBadgeText !== null ? (
                              <Badge
                                size="sm"
                                mono
                                tone="neutral"
                                className="d-ml-6"
                                title="Фиксированный курс операции"
                              >
                                {fxInfo.rateBadgeText}
                              </Badge>
                            ) : null}
                          </span>
                          <span
                            class={
                              mv.kind === 'in'
                                ? 'd-num d-amt-in'
                                : mv.kind === 'out'
                                  ? 'd-num d-amt-out'
                                  : 'd-num d-amt-tr'
                            }
                          >
                            {signedMovement(mv)}
                          </span>
                          <span class="d-log-row__actions">
                            <button
                              type="button"
                              class="d-icon-btn"
                              aria-label="Редактировать"
                              title="Редактировать операцию"
                              onClick={() => startEditMov(mv)}
                            >
                              <IconEdit size={14} />
                            </button>
                            <ConfirmDeleteBtn
                              iconOnly
                              ariaLabel="Удалить запись из журнала"
                              onConfirm={() => void money.deleteMovement(mv.id)}
                            />
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section class="d-card">
            <CardTitle
              mark="錠"
              text="Замки безопасности (BNPL / Кредиты)"
              aside={`${data.bnplLocks.length}/${bnplItems.length}`}
            />
            <div class="d-thin-bar d-mb-10" aria-hidden="true">
              <span
                class={locksPct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
                style={{ width: `${locksPct}%` }}
              />
            </div>
            <ul class="d-list">
              {bnplItems.map((lock) => {
                const checked = data.bnplLocks.includes(lock.id);
                return (
                  <li key={lock.id} class={checked ? 'd-task is-done' : 'd-task'}>
                    <label class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={checked}
                        onChange={() => toggleBnplLock(set, lock.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">{lock.title}</span>
                        <span class="d-task__due">{lock.desc}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* Правая колонка: график долгов, карантин 72ч, симулятор */}
        <div class="d-stack">
          <section class="d-card">
            <CardTitle
              mark="債"
              text="График долгов Т-Банк"
              aside={`${paidDebtsCount}/${sortedDebts.length} закрыто`}
            />
            <div class="d-thin-bar d-mb-10" aria-hidden="true">
              <span class="d-thin-bar__fill is-done" style={{ width: `${debtsPct}%` }} />
            </div>
            <p class="d-empty">
              Остаток долга автоматически равен сумме неоплаченных платежей графика. Кнопка «Оплачено» списывает сумму с Общего счёта и отмечает платёж в календаре.
            </p>
            <ul class="d-list">
              {sortedDebts.map((debt) => (
                <li key={debt.id} class={debt.paid ? 'd-debt-row is-paid' : 'd-debt-row'}>
                  {editDebtId === debt.id ? (
                    <form class="d-log-edit d-w-full" onSubmit={saveEditDebt}>
                      <input
                        class="d-input d-input--compact"
                        type="text"
                        placeholder="Название платежа"
                        value={editDebtTitle}
                        onInput={(e) => setEditDebtTitle(e.currentTarget.value)}
                      />
                      <div class="d-grid-2">
                        <input
                          class="d-input d-input--compact d-num"
                          type="text"
                          inputMode="decimal"
                          placeholder="Сумма, ₽"
                          value={editDebtAmt}
                          onInput={(e) => setEditDebtAmt(e.currentTarget.value)}
                        />
                        <DateField
                          value={editDebtDue}
                          today={today}
                          onChange={(v) => {
                            if (v !== '') setEditDebtDue(v);
                          }}
                        />
                      </div>
                      <div class="d-row-end">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => setEditDebtId(null)}
                        >
                          Отмена
                        </button>
                        <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                          Сохранить
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div class="d-debt-row__info">
                        <span class="d-debt-row__title">{debt.title}</span>
                        <span
                          class={
                            debt.due < today && !debt.paid
                              ? 'd-debt-row__sub is-late d-num'
                              : 'd-debt-row__sub d-num'
                          }
                        >
                          {debt.deadlineLabel} ·{' '}
                          <span class={debt.paid ? 'is-pos' : 'is-neg'}>
                            {formatMoney(debt.amtMinor, 'RUB')}
                          </span>
                        </span>
                      </div>
                      <div class="d-debt-row__act">
                        {debt.paid ? (
                          <span class="d-badge-done">Оплачено ✓</span>
                        ) : (
                          <button
                            type="button"
                            class="d-btn d-btn--sm d-btn--plus"
                            onClick={() => void handlePayDebt(debt)}
                          >
                            Оплачено
                          </button>
                        )}
                        <button
                          type="button"
                          class="d-icon-btn"
                          aria-label="Редактировать платёж"
                          title="Редактировать платёж"
                          onClick={() => startEditDebt(debt)}
                        >
                          <IconEdit size={14} />
                        </button>
                        <ConfirmDeleteBtn
                          iconOnly
                          ariaLabel="Удалить из графика"
                          onConfirm={() => {
                            removeDebtScheduleItem(set, debt.id);
                            onNotify('Платёж удалён · остаток долга пересчитан');
                          }}
                        />
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>

            {showAddDebt ? (
              <form class="d-form d-form--col d-mt-12" onSubmit={submitNewDebt}>
                <input
                  class="d-input d-input--compact"
                  type="text"
                  placeholder="Название платежа"
                  value={newDebtTitle}
                  onInput={(e) => setNewDebtTitle(e.currentTarget.value)}
                />
                <div class="d-grid-2">
                  <input
                    class="d-input d-input--compact d-num"
                    type="text"
                    inputMode="decimal"
                    placeholder="Сумма, ₽"
                    value={newDebtAmt}
                    onInput={(e) => setNewDebtAmt(e.currentTarget.value)}
                  />
                  <DateField
                    value={newDebtDue}
                    today={today}
                    onChange={(v) => {
                      if (v !== '') setNewDebtDue(v);
                    }}
                  />
                </div>
                <div class="d-row-end">
                  <button type="button" class="d-btn d-btn--sm" onClick={() => setShowAddDebt(false)}>
                    Отмена
                  </button>
                  <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                    Добавить
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" class="d-add" onClick={() => setShowAddDebt(true)}>
                + Добавить платёж в график
              </button>
            )}
          </section>

          <section class="d-card">
            <CardTitle mark="氷" text="Карантин 72 часа" aside={`${data.wishes.length}`} />
            <p class="d-empty">
              Любая импульсивная покупка отлёживается 72 часа. Посмотри цену в ночных сменах до оплаты.
            </p>

            <form class="d-grid-wish" onSubmit={submitWish}>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Что хочется купить"
                value={wishText}
                onInput={(e) => setWishText(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact d-num"
                type="text"
                inputMode="decimal"
                placeholder="Цена ₽"
                value={wishPrice}
                onInput={(e) => setWishPrice(e.currentTarget.value)}
              />
              <button type="submit" class="d-btn d-btn--sm">
                В лёд
              </button>
            </form>

            {data.wishes.length > 0 ? (
              <ul class="d-list d-mt-10">
                {data.wishes.map((w) => {
                  const leftMs = w.startedAt + QUARANTINE_MS - nowMs;
                  const ripe = leftMs <= 0;
                  const priceNum = Number(w.priceText.replace(',', '.')) || 0;
                  const shiftsEq = priceNum > 0 ? (priceNum / (Number(lastShift.amountText) || 5000)).toFixed(1) : null;
                  return (
                    <li key={w.id} class="d-list__row">
                      <span class="d-dates__label">
                        {w.text}
                        {w.priceText ? (
                          <span class="d-muted-sm d-num">
                            {' '}
                            · {w.priceText} ₽{shiftsEq ? ` (~${shiftsEq} см.)` : ''}
                          </span>
                        ) : null}
                      </span>
                      <span class={ripe ? 'd-dates__when is-ripe d-num' : 'd-dates__when d-num'}>
                        {ripe ? '72ч прошли' : `${Math.ceil(leftMs / 3_600_000)} ч`}
                      </span>
                      <button
                        type="button"
                        class="d-icon-btn"
                        aria-label="Отказаться / убрать"
                        title="Убрать из карантина"
                        onClick={() => removeWish(set, w.id)}
                      >
                        ×
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>

          <section class="d-card">
            <CardTitle mark="算" text="Симулятор накоплений (CoE ¥2M)" />
            <div class="d-grid-2">
              <div class="d-field d-mb-0">
                <span class="d-field__label">Откладывать в месяц, ₽</span>
                <div class="d-seg d-seg--wide d-seg--sm">
                  <button
                    type="button"
                    class={data.sim.monthlySaveRub === 150_000 ? 'is-on' : ''}
                    onClick={() => patchSim(set, { scenario: 'A', monthlySaveRub: 150_000 })}
                  >
                    150к
                  </button>
                  <button
                    type="button"
                    class={data.sim.monthlySaveRub === 185_000 ? 'is-on' : ''}
                    onClick={() => patchSim(set, { scenario: 'B', monthlySaveRub: 185_000 })}
                  >
                    185к
                  </button>
                  <button
                    type="button"
                    class={data.sim.monthlySaveRub === 210_000 ? 'is-on' : ''}
                    onClick={() => patchSim(set, { scenario: 'B', monthlySaveRub: 210_000 })}
                  >
                    210к
                  </button>
                </div>
              </div>
              <div class="d-field d-mb-0">
                <span class="d-field__label">Жильё в Японии</span>
                <div class="d-seg d-seg--wide d-seg--sm">
                  <button
                    type="button"
                    class={data.sim.housing === '1k' ? 'is-on' : ''}
                    onClick={() => patchSim(set, { housing: '1k' })}
                  >
                    1K квартира
                  </button>
                  <button
                    type="button"
                    class={data.sim.housing === 'share' ? 'is-on' : ''}
                    onClick={() => patchSim(set, { housing: 'share' })}
                  >
                    Sharehouse
                  </button>
                </div>
              </div>
            </div>

            <div class="d-grid-2 d-mt-10">
              <label class="d-field d-mb-0">
                <span class="d-field__label">
                  Горизонт (мес. работы): <strong class="d-num is-acc">{data.sim.startMonths}</strong>
                </span>
                <input
                  type="range"
                  min={10}
                  max={19}
                  value={data.sim.startMonths}
                  style={{ '--range-pct': `${monthsRangePct}%` } as Record<string, string>}
                  onInput={(e) => patchSim(set, { startMonths: Number(e.currentTarget.value) })}
                />
              </label>
              <label class="d-field d-mb-0">
                <span class="d-field__label d-nowrap">
                  Единый курс ₽/¥:{' '}
                  <strong class="d-num is-acc d-nowrap">
                    {unifiedFx.toFixed(2).replace('.', ',')} ₽/¥
                  </strong>
                </span>
                <input
                  type="range"
                  min={50}
                  max={85}
                  value={Math.min(85, Math.max(50, Math.round(unifiedFx * 100)))}
                  style={{ '--range-pct': `${fxRangePct}%` } as Record<string, string>}
                  onInput={(e) => {
                    const fx = Number(e.currentTarget.value) / 100;
                    patchSim(set, { fxRate: fx });
                    setRateVal(fx.toFixed(2).replace('.', ','));
                    void money.setJpyRate(fx.toFixed(2), today);
                  }}
                />
              </label>
            </div>

            <div class="d-sim-summary d-mt-12">
              <div>
                <span class="d-muted-sm">К вылету (09.2028)</span>
                <div class="d-num d-sim-big">¥{simCalc.totJpy.toLocaleString('ru-RU')}</div>
                <span class="d-muted-sm d-num">{simCalc.totRub.toLocaleString('ru-RU')} ₽</span>
              </div>
              <div>
                <span class="d-muted-sm">На подачу CoE (04.2028)</span>
                <div class="d-num d-sim-big">¥{simCalc.coeJpy.toLocaleString('ru-RU')}</div>
                <span class={simCalc.coePct >= 100 ? 'd-muted-sm d-amt-in d-num' : 'd-muted-sm d-num'}>
                  {simCalc.coePct}% от порога ¥2M
                </span>
              </div>
            </div>

            <ul class="d-list d-mt-10">
              {simCalc.cities.map((c) => (
                <li key={c.name} class="d-list__row">
                  <span>{c.name} (после года школы и въезда)</span>
                  <span class="d-num">
                    ¥{Math.max(0, c.net).toLocaleString('ru-RU')} · <strong>{c.runway} мес.</strong>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
