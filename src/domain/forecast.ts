import { formatMoney } from './money';
import type { Account, Currency, DayKey, Movement } from './types';

const RU_MONTHS_LOCATIVE = [
  'январе',
  'феврале',
  'марте',
  'апреле',
  'мае',
  'июне',
  'июле',
  'августе',
  'сентябре',
  'октябре',
  'ноябре',
  'декабре',
] as const;

function parseYmdUtc(ymd: DayKey): number {
  const parts = ymd.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d);
}

function addDaysYmd(ymd: DayKey, deltaDays: number): DayKey {
  const ms = parseYmdUtc(ymd) + Math.round(deltaDays) * 86_400_000;
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysYmd(from: DayKey, to: DayKey): number {
  return Math.round((parseYmdUtc(to) - parseYmdUtc(from)) / 86_400_000);
}

/** Форматирует дату в предложном падеже: «в июне 2028». */
export function formatRuMonthYearLocative(ymd: DayKey): string {
  const parts = ymd.split('-').map(Number);
  const y = parts[0] ?? 2028;
  const mIdx = Math.min(11, Math.max(0, (parts[1] ?? 1) - 1));
  return `в ${RU_MONTHS_LOCATIVE[mIdx]} ${y}`;
}

/* ==========================================================================
   1. Прогноз закрытия цели CoE ¥2 000 000
   ========================================================================== */

export type CoeForecastBasis = 'achieved' | 'actual' | 'planned' | 'stalled';

export interface CoeForecastInput {
  readonly today: DayKey;
  readonly savingsJpy: number;
  readonly targetJpy?: number;
  readonly debtMinor?: number;
  readonly debts?: ReadonlyArray<{
    readonly due: DayKey;
    readonly amtMinor: number;
    readonly paid: boolean;
  }>;
  readonly movements: Readonly<Record<string, Movement>>;
  readonly simMonthlySaveRub: number;
  readonly fxRate: number;
  readonly coeDeadlineDay?: DayKey;
  readonly departureDay?: DayKey;
}

export interface CoeForecastResult {
  readonly basis: CoeForecastBasis;
  readonly targetJpy: number;
  readonly remainingJpy: number;
  readonly progressPct: number;
  readonly actualMonthlyJpy: number;
  readonly plannedMonthlyJpy: number;
  readonly requiredMonthlyJpy: number;
  readonly projectedDay: DayKey | null;
  readonly projectedMonthLabel: string | null;
  readonly onTimeForDeparture: boolean;
  readonly headline: string;
  readonly subline: string;
}

export function computeCoeForecast(input: CoeForecastInput): CoeForecastResult {
  const targetJpy = input.targetJpy ?? 2_000_000;
  const coeDeadlineDay = input.coeDeadlineDay ?? '2028-04-01';
  const departureDay = input.departureDay ?? '2028-10-01';
  const savingsJpy = Math.max(0, Math.round(input.savingsJpy));
  const remainingJpy = Math.max(0, targetJpy - savingsJpy);
  const progressPct =
    targetJpy > 0 ? Math.min(100, Math.max(0, Math.round((savingsJpy / targetJpy) * 100))) : 100;

  // Фактический нетто-приток в копилку (acc_copilka) за последние 90 дней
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

  const safeFx = Number.isFinite(input.fxRate) && input.fxRate > 0 ? input.fxRate : 0.75;
  const plannedMonthlyJpy =
    input.simMonthlySaveRub > 0 ? Math.round(input.simMonthlySaveRub / safeFx) : 0;

  const daysToCoe = Math.max(1, diffDaysYmd(input.today, coeDeadlineDay));
  const monthsToCoe = Math.max(0.5, daysToCoe / 30.4375);
  const requiredMonthlyJpy =
    remainingJpy > 0 ? Math.ceil(remainingJpy / monthsToCoe) : 0;

  if (remainingJpy === 0) {
    const label = formatRuMonthYearLocative(input.today);
    return {
      basis: 'achieved',
      targetJpy,
      remainingJpy: 0,
      progressPct: 100,
      actualMonthlyJpy,
      plannedMonthlyJpy,
      requiredMonthlyJpy: 0,
      projectedDay: input.today,
      projectedMonthLabel: label,
      onTimeForDeparture: true,
      headline: 'Цель CoE ¥2 000 000 полностью закрыта ✓',
      subline: `Накоплено ¥${savingsJpy.toLocaleString('ru-RU')} — финансовое требование для визы выполнено.`,
    };
  }

  if (actualMonthlyJpy > 0) {
    const monthsNeeded = remainingJpy / actualMonthlyJpy;
    if (monthsNeeded <= 120) {
      const projectedDay = addDaysYmd(input.today, Math.ceil(monthsNeeded * 30.4375));
      const projectedMonthLabel = formatRuMonthYearLocative(projectedDay);
      const onTime = projectedDay <= departureDay;
      return {
        basis: 'actual',
        targetJpy,
        remainingJpy,
        progressPct,
        actualMonthlyJpy,
        plannedMonthlyJpy,
        requiredMonthlyJpy,
        projectedDay,
        projectedMonthLabel,
        onTimeForDeparture: onTime,
        headline: `При текущем темпе цель будет закрыта ${projectedMonthLabel}`,
        subline: `Фактический темп (90 дн.): +¥${actualMonthlyJpy.toLocaleString('ru-RU')}/мес · осталось ¥${remainingJpy.toLocaleString('ru-RU')} · для CoE к весне 2028 нужно ~¥${requiredMonthlyJpy.toLocaleString('ru-RU')}/мес.`,
      };
    }
  }

  if (plannedMonthlyJpy > 0) {
    const debtMinor = input.debtMinor ?? 0;
    const unpaidDebts = (input.debts ?? []).filter((d) => !d.paid && d.due > input.today);
    const lastDebtDay = unpaidDebts.reduce<DayKey>(
      (max, d) => (d.due > max ? d.due : max),
      input.today,
    );
    const accStartDay = debtMinor > 0 && lastDebtDay > input.today ? lastDebtDay : input.today;
    const monthsNeeded = remainingJpy / plannedMonthlyJpy;
    const projectedDay = addDaysYmd(accStartDay, Math.ceil(monthsNeeded * 30.4375));
    const projectedMonthLabel = formatRuMonthYearLocative(projectedDay);
    const onTime = projectedDay <= departureDay;
    const phaseNote =
      debtMinor > 0 && accStartDay > input.today
        ? `После закрытия долга (${formatRuMonthYearLocative(accStartDay)}) по плану симулятора`
        : 'По плановому темпу симулятора';

    return {
      basis: 'planned',
      targetJpy,
      remainingJpy,
      progressPct,
      actualMonthlyJpy,
      plannedMonthlyJpy,
      requiredMonthlyJpy,
      projectedDay,
      projectedMonthLabel,
      onTimeForDeparture: onTime,
      headline: `При плановом темпе цель будет закрыта ${projectedMonthLabel}`,
      subline: `${phaseNote} (+¥${plannedMonthlyJpy.toLocaleString('ru-RU')}/мес) · осталось ¥${remainingJpy.toLocaleString('ru-RU')} · ориентир к подаче CoE: ~¥${requiredMonthlyJpy.toLocaleString('ru-RU')}/мес.`,
    };
  }

  return {
    basis: 'stalled',
    targetJpy,
    remainingJpy,
    progressPct,
    actualMonthlyJpy: 0,
    plannedMonthlyJpy: 0,
    requiredMonthlyJpy,
    projectedDay: null,
    projectedMonthLabel: null,
    onTimeForDeparture: false,
    headline: 'Темп пополнения копилки пока не задан',
    subline: `Осталось накопить ¥${remainingJpy.toLocaleString('ru-RU')} · чтобы закрыть цель к подаче CoE, нужен темп ~¥${requiredMonthlyJpy.toLocaleString('ru-RU')}/мес.`,
  };
}

/* ==========================================================================
   2. Трекер темпа японского 0 → JLPT N3 (950 ч)
   ========================================================================== */

export type JpPaceVerdict = 'ahead' | 'on-track' | 'behind';

export interface JpPaceInput {
  readonly today: DayKey;
  readonly totalHours: number;
  readonly targetHours?: number;
  readonly startDay?: DayKey;
  readonly targetDay?: DayKey;
  readonly avgMinsPerDay14: number;
}

export interface JpPaceResult {
  readonly verdict: JpPaceVerdict;
  readonly verdictLabel: 'с опережением' | 'в графике' | 'отстаю';
  readonly totalHours: number;
  readonly targetHours: number;
  readonly expectedHoursNow: number;
  readonly deltaHours: number;
  readonly remainingHours: number;
  readonly requiredMinsPerDay: number;
  readonly avgMinsPerDay14: number;
  readonly projectedFinishDay: DayKey | null;
  readonly projectedFinishLabel: string;
}

export function computeJpPaceStatus(input: JpPaceInput): JpPaceResult {
  const targetHours = input.targetHours ?? 950;
  const startDay = input.startDay ?? '2026-12-01';
  const targetDay = input.targetDay ?? '2028-10-01';
  const totalHours = Math.max(0, Math.round(input.totalHours * 10) / 10);
  const avgMins14 = Math.max(0, Math.round(input.avgMinsPerDay14));

  const totalSpanDays = Math.max(1, diffDaysYmd(startDay, targetDay));
  const elapsedDays = Math.min(totalSpanDays, Math.max(0, diffDaysYmd(startDay, input.today)));
  const remainingDays = Math.max(0, diffDaysYmd(input.today, targetDay));

  const expectedHoursNow =
    Math.round(((targetHours * elapsedDays) / totalSpanDays) * 10) / 10;
  const deltaHours = Math.round((totalHours - expectedHoursNow) * 10) / 10;
  const remainingHours = Math.max(0, Math.round((targetHours - totalHours) * 10) / 10);
  const requiredMinsPerDay =
    remainingHours === 0
      ? 0
      : remainingDays > 0
        ? Math.ceil((remainingHours * 60) / remainingDays)
        : Math.ceil(remainingHours * 60);

  let verdict: JpPaceVerdict;
  if (
    remainingHours === 0 ||
    deltaHours >= 15 ||
    (deltaHours >= -8 && avgMins14 >= requiredMinsPerDay + 12)
  ) {
    verdict = 'ahead';
  } else if (
    deltaHours <= -15 ||
    (deltaHours < 8 && avgMins14 < Math.max(15, requiredMinsPerDay - 15))
  ) {
    verdict = 'behind';
  } else {
    verdict = 'on-track';
  }

  const verdictLabel =
    verdict === 'ahead'
      ? 'с опережением'
      : verdict === 'on-track'
        ? 'в графике'
        : 'отстаю';

  let projectedFinishDay: DayKey | null = null;
  let projectedFinishLabel: string;
  if (remainingHours === 0) {
    projectedFinishDay = input.today;
    projectedFinishLabel = 'рубеж 950 ч закрыт ✓';
  } else if (avgMins14 > 0) {
    const daysNeeded = Math.ceil((remainingHours * 60) / avgMins14);
    if (daysNeeded <= 3650) {
      projectedFinishDay = addDaysYmd(input.today, daysNeeded);
      projectedFinishLabel = `прогноз 950 ч ${formatRuMonthYearLocative(projectedFinishDay)}`;
    } else {
      projectedFinishLabel = 'нужно ускорить темп для прогноза';
    }
  } else {
    projectedFinishLabel = 'нет сессий за 14 дн.';
  }

  return {
    verdict,
    verdictLabel,
    totalHours,
    targetHours,
    expectedHoursNow,
    deltaHours,
    remainingHours,
    requiredMinsPerDay,
    avgMinsPerDay14: avgMins14,
    projectedFinishDay,
    projectedFinishLabel,
  };
}

/* ==========================================================================
   3. Прозрачное описание курса и двойной записи для мультивалютных операций
   ========================================================================== */

export interface MovementFxSummary {
  readonly isCrossCurrencyTransfer: boolean;
  readonly isForeignDirect: boolean;
  readonly fromCurrency: Currency;
  readonly toCurrency: Currency | null;
  readonly fromAccountName: string;
  readonly toAccountName: string | null;
  readonly rateBadgeText: string | null;
  readonly secondaryAmountText: string | null;
}

function minorScale(cur: Currency): number {
  return cur === 'JPY' ? 1 : 100;
}

function fmtRateRub(rubPerUnit: number, cur: Currency): string {
  const unitSym = cur === 'JPY' ? '¥' : cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '₽';
  const decimals = cur === 'JPY' ? 4 : 2;
  const formatted = rubPerUnit
    .toFixed(decimals)
    .replace(/0+$/, '')
    .replace(/\.$/, '')
    .replace('.', ',');
  return `${formatted} ₽/${unitSym}`;
}

export function describeMovementFx(
  mv: Movement,
  accounts: Readonly<Record<string, Account>>,
): MovementFxSummary {
  const fromAcc = accounts[mv.accountId];
  const toAcc = mv.toAccountId !== null ? accounts[mv.toAccountId] : undefined;
  const fromName = fromAcc?.name ?? mv.accountId;
  const toName = toAcc?.name ?? mv.toAccountId;

  if (mv.kind === 'transfer' && toAcc !== undefined && toAcc.cur !== mv.cur) {
    const fromMajor = mv.amt / minorScale(mv.cur);
    const toAmtMinor = mv.toAmt ?? 0;
    const toMajor = toAmtMinor / minorScale(toAcc.cur);
    let rateBadgeText: string | null = null;
    if (fromMajor > 0 && toMajor > 0) {
      if (mv.cur === 'RUB') {
        rateBadgeText = fmtRateRub(fromMajor / toMajor, toAcc.cur);
      } else if (toAcc.cur === 'RUB') {
        rateBadgeText = fmtRateRub(toMajor / fromMajor, mv.cur);
      } else {
        rateBadgeText = `${(fromMajor / toMajor).toFixed(4).replace('.', ',')} ${mv.cur}/${toAcc.cur}`;
      }
    }
    return {
      isCrossCurrencyTransfer: true,
      isForeignDirect: false,
      fromCurrency: mv.cur,
      toCurrency: toAcc.cur,
      fromAccountName: fromName,
      toAccountName: toName ?? null,
      rateBadgeText,
      secondaryAmountText: toAmtMinor > 0 ? `+${formatMoney(toAmtMinor, toAcc.cur)}` : null,
    };
  }

  if (mv.cur !== 'RUB') {
    const rateBadgeText =
      mv.rateMicro !== null && mv.rateMicro > 0
        ? fmtRateRub(mv.rateMicro / 1_000_000, mv.cur)
        : null;
    return {
      isCrossCurrencyTransfer: false,
      isForeignDirect: true,
      fromCurrency: mv.cur,
      toCurrency: null,
      fromAccountName: fromName,
      toAccountName: toName ?? null,
      rateBadgeText,
      secondaryAmountText: `≈ ${formatMoney(Math.abs(mv.baseAmt), 'RUB')}`,
    };
  }

  return {
    isCrossCurrencyTransfer: false,
    isForeignDirect: false,
    fromCurrency: mv.cur,
    toCurrency: toAcc?.cur ?? null,
    fromAccountName: fromName,
    toAccountName: toName ?? null,
    rateBadgeText: null,
    secondaryAmountText: null,
  };
}
