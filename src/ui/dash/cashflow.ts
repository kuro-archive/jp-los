// ══════════════════════════════════════════════════════════════════════════════
// ФИНАНСОВЫЙ РАДАР: ПРОГНОЗ КАССОВОГО РАЗРЫВА (30 / 60 ДНЕЙ) И СВЕРКА ДОЛГА
// ══════════════════════════════════════════════════════════════════════════════

import type { DebtScheduleItem } from '../../data/finance';
import { addDays, daysBetween } from './dates';
import type { Ymd } from './model';

export interface CashflowRunwayInput {
  readonly today: Ymd;
  /** Текущий остаток на карте (в копейках) */
  readonly cardMinor: number;
  /** Средний доход за 1 смену (в копейках), дефолт 500 000 (= 5 000 ₽) */
  readonly avgShiftMinor: number;
  /** Оценка ежедневного бытового расхода (в копейках/день) */
  readonly dailyBurnMinor: number;
  /** Резерв под 6% НПД за текущий месяц (в копейках) */
  readonly npdReserveMinor: number;
  /** Неоплаченные строки графика долгов */
  readonly debts: readonly DebtScheduleItem[];
  /** Горизонт прогноза в днях (30 или 60) */
  readonly horizonDays: number;
}

export interface CashflowRunwayResult {
  readonly horizonDays: number;
  /** Стартовый доступный буфер после вычета резерва НПД */
  readonly availableStartMinor: number;
  /** Сумма обязательных платежей по графику на горизонте */
  readonly scheduledDebtsMinor: number;
  /** Количество обязательных платежей на горизонте */
  readonly scheduledDebtsCount: number;
  /** Прогнозируемые бытовые расходы на горизонте */
  readonly projectedLivingMinor: number;
  /** Минимальный прогнозируемый остаток на горизонте (может быть < 0) */
  readonly minBalanceMinor: number;
  /** Дата первого кассового разрыва (когда остаток уходит < 0), либо null */
  readonly firstGapDay: Ymd | null;
  /** Сколько дней до кассового разрыва, либо null */
  readonly daysToGap: number | null;
  /** Сколько ₽ (в копейках) не хватает для безопасного прохождения горизонта */
  readonly shortfallMinor: number;
  /** Сколько смен нужно для перекрытия разрыва */
  readonly shiftsNeeded: number;
  /** Ближайший обязательный платёж на горизонте */
  readonly nextDebt: { readonly title: string; readonly due: Ymd; readonly amtMinor: number } | null;
}

export function computeCashflowRunway(input: CashflowRunwayInput): CashflowRunwayResult {
  const horizon = Math.max(1, Math.round(input.horizonDays));
  const endDay = addDays(input.today, horizon);
  const availableStartMinor = input.cardMinor - Math.max(0, input.npdReserveMinor);
  const dailyBurn = Math.max(0, Math.round(input.dailyBurnMinor));

  const upcomingDebts = input.debts
    .filter((d) => !d.paid && d.due <= endDay)
    .sort((a, b) => a.due.localeCompare(b.due));

  const debtByOffset = new Map<number, number>();
  let scheduledDebtsMinor = 0;
  for (const d of upcomingDebts) {
    scheduledDebtsMinor += d.amtMinor;
    const rawOffset = daysBetween(input.today, d.due);
    const offset = Math.max(0, Math.min(horizon, rawOffset));
    debtByOffset.set(offset, (debtByOffset.get(offset) ?? 0) + d.amtMinor);
  }

  let running = availableStartMinor;
  let minBalanceMinor = availableStartMinor;
  let firstGapDay: Ymd | null = null;
  let daysToGap: number | null = null;

  for (let offset = 0; offset <= horizon; offset++) {
    if (offset > 0) {
      running -= dailyBurn;
    }
    const debtHit = debtByOffset.get(offset) ?? 0;
    if (debtHit > 0) {
      running -= debtHit;
    }
    if (running < minBalanceMinor) {
      minBalanceMinor = running;
    }
    if (running < 0 && firstGapDay === null) {
      firstGapDay = addDays(input.today, offset);
      daysToGap = offset;
    }
  }

  const shortfallMinor = minBalanceMinor < 0 ? Math.abs(minBalanceMinor) : 0;
  const safeShift = input.avgShiftMinor > 0 ? input.avgShiftMinor : 500_000;
  const shiftsNeeded = shortfallMinor > 0 ? Math.ceil(shortfallMinor / safeShift) : 0;
  const firstDebt = upcomingDebts[0] ?? null;

  return {
    horizonDays: horizon,
    availableStartMinor,
    scheduledDebtsMinor,
    scheduledDebtsCount: upcomingDebts.length,
    projectedLivingMinor: dailyBurn * horizon,
    minBalanceMinor,
    firstGapDay,
    daysToGap,
    shortfallMinor,
    shiftsNeeded,
    nextDebt: firstDebt
      ? { title: firstDebt.title, due: firstDebt.due, amtMinor: firstDebt.amtMinor }
      : null,
  };
}

export interface DebtReconciliation {
  readonly liveDebtMinor: number;
  readonly scheduleUnpaidMinor: number;
  /** liveDebtMinor - scheduleUnpaidMinor */
  readonly diffMinor: number;
  /** Есть ли значимое расхождение (> 100 ₽) */
  readonly hasDrift: boolean;
}

/** Сверка реального баланса счёта долга (`acc_debt`) с суммой неоплаченных строк графика. */
export function reconcileDebtVsSchedule(
  liveDebtMinor: number,
  debts: readonly DebtScheduleItem[],
): DebtReconciliation {
  const scheduleUnpaidMinor = debts
    .filter((d) => !d.paid)
    .reduce((sum, d) => sum + Math.max(0, d.amtMinor), 0);
  const diffMinor = liveDebtMinor - scheduleUnpaidMinor;
  return {
    liveDebtMinor,
    scheduleUnpaidMinor,
    diffMinor,
    hasDrift: Math.abs(diffMinor) >= 10_000, // >= 100 ₽
  };
}
