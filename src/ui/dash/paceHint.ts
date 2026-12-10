import { formatMoney } from '../../domain/money';
import { CATEGORY_TITLES, type DayKey, type Movement } from '../../domain/types';
import { formatShort } from './dates';
import { signedMovement, titleOfMovement } from './money';

const MONTHS_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

function parseYmdUtc(ymd: DayKey): number {
  const parts = ymd.split('-').map(Number);
  return Date.UTC(parts[0] ?? 1970, (parts[1] ?? 1) - 1, parts[2] ?? 1);
}

function addDaysYmd(ymd: DayKey, deltaDays: number): DayKey {
  const dt = new Date(parseYmdUtc(ymd) + Math.round(deltaDays) * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysYmd(from: DayKey, to: DayKey): number {
  return Math.round((parseYmdUtc(to) - parseYmdUtc(from)) / 86_400_000);
}

function formatMonthYearShort(ymd: DayKey): string {
  const parts = ymd.split('-').map(Number);
  const y = parts[0] ?? 2028;
  const mIdx = Math.min(11, Math.max(0, (parts[1] ?? 1) - 1));
  return `${MONTHS_SHORT_RU[mIdx]} ${y}`;
}

/* ---------- 1. Компактная строка прогноза CoE ¥2 000 000 для KPI Финансов ---------- */

export interface CoeKpiPaceInput {
  readonly today: DayKey;
  readonly savingsJpy: number;
  readonly targetJpy?: number;
  readonly debtMinor: number;
  readonly debts: ReadonlyArray<{ readonly due: DayKey; readonly paid: boolean }>;
  readonly movements: Readonly<Record<string, Movement>>;
  readonly simMonthlySaveRub: number;
  readonly fxRate: number;
}

export function computeCoeKpiPaceHint(input: CoeKpiPaceInput): string {
  const targetJpy = input.targetJpy ?? 2_000_000;
  const savings = Math.max(0, Math.round(input.savingsJpy));
  const remaining = Math.max(0, targetJpy - savings);
  if (remaining === 0) return 'порог ¥2M закрыт ✓';

  const windowStart = addDaysYmd(input.today, -89);
  let net90Jpy = 0;
  for (const mv of Object.values(input.movements)) {
    if (mv.del || mv.day < windowStart || mv.day > input.today) continue;
    if (mv.kind === 'transfer' && mv.toAccountId === 'acc_copilka') {
      net90Jpy += mv.toAmt ?? mv.amt;
    } else if (mv.kind === 'transfer' && mv.accountId === 'acc_copilka') {
      net90Jpy -= mv.amt;
    } else if (mv.accountId === 'acc_copilka' && mv.kind === 'in') {
      net90Jpy += mv.amt;
    } else if (mv.accountId === 'acc_copilka' && mv.kind === 'out') {
      net90Jpy -= mv.amt;
    }
  }
  const actualMonthlyJpy = net90Jpy > 0 ? Math.round(net90Jpy / 3) : 0;
  if (actualMonthlyJpy > 0) {
    const monthsNeeded = remaining / actualMonthlyJpy;
    if (monthsNeeded <= 120) {
      const finishDay = addDaysYmd(input.today, Math.ceil(monthsNeeded * 30.4375));
      return `прогноз ¥2M: ${formatMonthYearShort(finishDay)}`;
    }
  }

  const safeFx = Number.isFinite(input.fxRate) && input.fxRate > 0 ? input.fxRate : 0.75;
  const plannedMonthlyJpy =
    input.simMonthlySaveRub > 0 ? Math.round(input.simMonthlySaveRub / safeFx) : 0;
  if (plannedMonthlyJpy > 0) {
    const unpaid = input.debts.filter((d) => !d.paid && d.due > input.today);
    const lastDebtDay = unpaid.reduce<DayKey>(
      (max, d) => (d.due > max ? d.due : max),
      input.today,
    );
    const startDay = input.debtMinor > 0 && lastDebtDay > input.today ? lastDebtDay : input.today;
    const monthsNeeded = remaining / plannedMonthlyJpy;
    if (monthsNeeded <= 120) {
      const finishDay = addDaysYmd(startDay, Math.ceil(monthsNeeded * 30.4375));
      return `по плану ¥2M: ${formatMonthYearShort(finishDay)}`;
    }
  }

  return 'цель CoE ¥2M';
}

/* ---------- 2. Компактная строка нужного темпа до 950 ч (JLPT N3) для KPI Японского ---------- */

export function computeJpKpiPaceHint(opts: {
  readonly today: DayKey;
  readonly totalHours: number;
  readonly avgMinsPerDay14: number;
  readonly targetHours?: number;
  readonly targetDay?: DayKey;
}): string {
  const targetHours = opts.targetHours ?? 950;
  const targetDay = opts.targetDay ?? '2028-07-02';
  const remHours = Math.max(0, targetHours - opts.totalHours);
  if (remHours <= 0) return `рубеж ${targetHours} ч к N3 закрыт ✓`;

  const daysLeft = Math.max(1, diffDaysYmd(opts.today, targetDay));
  const needMins = Math.ceil((remHours * 60) / daysLeft);
  return `~${opts.avgMinsPerDay14} м/д · к N3 нужно ~${needMins} м/д`;
}

/* ---------- 3. Поиск, фильтрация и подсчёт суммы по журналу операций ---------- */

export type MovementFilterKind = 'all' | 'in' | 'out' | 'transfer';

export interface FilteredMovementsResult {
  readonly items: readonly Movement[];
  readonly isFiltered: boolean;
  readonly summaryLabel: string;
}

const normSpaces = (s: string): string => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim().toLowerCase();
const squashDigits = (s: string): string => s.replace(/[\s\u00a0\u202f]/g, '').toLowerCase();

export function filterMovementsLog(
  movements: readonly Movement[],
  filterKind: MovementFilterKind,
  rawQuery: string,
): FilteredMovementsResult {
  const qNorm = normSpaces(rawQuery);
  const qCompact = squashDigits(rawQuery);
  const isFiltered = filterKind !== 'all' || qNorm !== '';

  const items = movements.filter((mv) => {
    if (filterKind === 'in' && mv.kind !== 'in') return false;
    if (filterKind === 'out' && mv.kind !== 'out') return false;
    if (
      filterKind === 'transfer' &&
      mv.kind !== 'transfer' &&
      mv.kind !== 'correction' &&
      mv.category !== 'debt-payment'
    ) {
      return false;
    }

    if (qNorm === '') return true;

    const title = titleOfMovement(mv);
    const catTitle = CATEGORY_TITLES[mv.category] ?? '';
    const signed = signedMovement(mv);
    const majorAmt = mv.cur === 'JPY' ? String(mv.amt) : String(mv.amt / 100);
    const toAmtStr = mv.toAmt !== null ? String(mv.toAmt) : '';
    const haystack = normSpaces(
      `${title} ${mv.note} ${catTitle} ${mv.day} ${formatShort(mv.day)} ${signed}`,
    );
    if (haystack.includes(qNorm)) return true;

    const compactHaystack = squashDigits(`${signed} ${majorAmt} ${toAmtStr}`);
    return qCompact !== '' && compactHaystack.includes(qCompact);
  });

  let inMinor = 0;
  let outMinor = 0;
  let trMinor = 0;
  for (const mv of items) {
    const rub = Math.abs(mv.baseAmt);
    if (mv.kind === 'in') inMinor += rub;
    else if (mv.kind === 'out') outMinor += rub;
    else if (mv.kind === 'transfer') trMinor += rub;
  }

  let summaryLabel = '';
  if (items.length > 0) {
    if (filterKind === 'in' || (inMinor > 0 && outMinor === 0 && trMinor === 0)) {
      summaryLabel = `+${formatMoney(inMinor, 'RUB')}`;
    } else if (filterKind === 'out' || (outMinor > 0 && inMinor === 0 && trMinor === 0)) {
      summaryLabel = `\u2212${formatMoney(outMinor, 'RUB')}`;
    } else if (filterKind === 'transfer' || (trMinor > 0 && inMinor === 0 && outMinor === 0)) {
      summaryLabel = `→ ${formatMoney(trMinor, 'RUB')}`;
    } else {
      const parts: string[] = [];
      if (inMinor > 0) parts.push(`+${formatMoney(inMinor, 'RUB')}`);
      if (outMinor > 0) parts.push(`\u2212${formatMoney(outMinor, 'RUB')}`);
      if (trMinor > 0 && parts.length === 0) parts.push(`→ ${formatMoney(trMinor, 'RUB')}`);
      summaryLabel = parts.join(' / ');
    }
  }

  return {
    items,
    isFiltered,
    summaryLabel,
  };
}

/* ---------- 4. «Цена в сменах» по среднему чеку смены ---------- */

export function formatShiftCost(amountMinor: number, avgShiftMinor: number): string | null {
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return null;
  if (!Number.isFinite(avgShiftMinor) || avgShiftMinor <= 0) return null;
  const shifts = amountMinor / avgShiftMinor;
  if (shifts < 0.05) return null;
  const rounded = shifts >= 10 ? Math.round(shifts) : Math.round(shifts * 10) / 10;
  const label = String(rounded).replace('.', ',');
  return `≈ ${label} см.`;
}

/* ---------- 5. Burn-rate, безопасный дневной бюджет и резерв 6% НПД ---------- */

export interface MonthlyBurnMetrics {
  readonly dayOfMonth: number;
  readonly daysInMonth: number;
  readonly daysLeft: number;
  readonly burnPerDayMinor: number;
  readonly projectedMinor: number;
  readonly safePerDayMinor: number;
  readonly overBudget: boolean;
}

export function computeMonthlyBurnMetrics(
  today: DayKey,
  spentMinor: number,
  limitMinor: number,
): MonthlyBurnMetrics {
  const parts = today.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = parts[1] ?? 12;
  const dayOfMonth = Math.max(1, parts[2] ?? 1);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysLeft = Math.max(1, daysInMonth - dayOfMonth + 1);
  const safeSpent = Math.max(0, spentMinor);
  const safeLimit = Math.max(0, limitMinor);
  const burnPerDayMinor = Math.round(safeSpent / dayOfMonth);
  const projectedMinor = Math.round(burnPerDayMinor * daysInMonth);
  const remaining = Math.max(0, safeLimit - safeSpent);
  const safePerDayMinor = Math.round(remaining / daysLeft);
  return {
    dayOfMonth,
    daysInMonth,
    daysLeft,
    burnPerDayMinor,
    projectedMinor,
    safePerDayMinor,
    overBudget: safeLimit > 0 && projectedMinor > safeLimit,
  };
}

export function computeMonthShiftNpdReserveMinor(
  today: DayKey,
  movements: Readonly<Record<string, Movement>>,
): number {
  const ym = today.slice(0, 7);
  let monthShiftsMinor = 0;
  for (const mv of Object.values(movements)) {
    if (mv.del || mv.kind !== 'in' || mv.category !== 'shift') continue;
    if (mv.day.slice(0, 7) !== ym) continue;
    monthShiftsMinor += Math.max(0, mv.baseAmt);
  }
  return Math.round(monthShiftsMinor * 0.06);
}
