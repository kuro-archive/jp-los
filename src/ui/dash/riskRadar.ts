// ══════════════════════════════════════════════════════════════════════════════
// РАДАР РИСКОВ, АВТОПИЛОТ ДНЯ (NEXT BEST ACTION) И НЕДЕЛЬНЫЙ АУДИТ JP28
// 100% детерминированное офлайн-ядро поверх локального UiData + MoneyView.
// ══════════════════════════════════════════════════════════════════════════════

import { shortWindows } from '../../data/plan';
import { formatMoney } from '../../domain/money';
import { computeCashflowRunway } from './cashflow';
import { openTasksSorted, totalJpHours, type UiData } from './data';
import { addDays, daysBetween, formatShort } from './dates';
import type { DayMode } from './dayMode';
import { isLeechCard } from './fsrs';
import type { SearchDeepTarget } from './globalSearch';
import type { MoneyPort, Ymd } from './model';
import { computeMonthlyBurnMetrics } from './paceHint';

export type RiskSeverity = 'critical' | 'warn' | 'info';

export interface RiskAlert {
  readonly id: string;
  readonly severity: RiskSeverity;
  readonly area: string;
  readonly title: string;
  readonly detail: string;
  readonly actionLabel: string;
  readonly target: SearchDeepTarget;
}

export interface NextBestAction {
  readonly id: string;
  readonly title: string;
  readonly reason: string;
  readonly durationMin: number;
  readonly timerMode: 'focus' | 'jp' | 'net';
  readonly ctaLabel: string;
  readonly target: SearchDeepTarget;
}

export interface WeeklyAuditMetrics {
  readonly daysToFlight: number;
  readonly coeJpy: number;
  readonly coePct: number;
  readonly debtMinor: number;
  readonly debtPaidPct: number;
  readonly jpWeekMins: number;
  readonly jpWeekHours: number;
  readonly jpTargetWeekHours: number;
  readonly jpTotalHours: number;
  readonly jpDaysActive7d: number;
  readonly flashReviewed7d: number;
  readonly leechCardsCount: number;
  readonly openTechGaps: number;
  readonly crmActive: number;
  readonly crmStale: number;
  readonly habitAvgPct7d: number;
  readonly focusMinutes7d: number;
  readonly docsReady: number;
  readonly docsTotal: number;
  readonly docsReadyPct: number;
  readonly activeRisksCount: number;
}

const FLIGHT_TARGET_DAY: Ymd = '2028-10-01';
const JLPT_N3_DAY: Ymd = '2028-07-02';
const COE_TARGET_JPY = 2_000_000;
const BASE_DEBT_MINOR = 7_456_400; // 74 564 ₽

export function computeRiskRadar(opts: {
  readonly today: Ymd;
  readonly nowMs: number;
  readonly data: UiData;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly dayMode: DayMode;
}): readonly RiskAlert[] {
  const { today, nowMs, data, money } = opts;
  const alerts: RiskAlert[] = [];

  // 1. Критические 5-дневные окна JP28 (за 21 день до старта)
  for (const w of shortWindows) {
    const diff = daysBetween(today, w.start);
    if (diff >= -2 && diff <= 21) {
      alerts.push({
        id: `risk_win_${w.id}`,
        severity: diff <= 7 ? 'critical' : 'warn',
        area: 'Окно JP28',
        title: `${w.title}`,
        detail: diff < 0 ? 'Окно открыто сейчас — не пропусти!' : `Через ${diff} дн. (${formatShort(w.start)})`,
        actionLabel: 'Открыть окна',
        target: { kind: 'milestone', section: 'projects', subtab: 'milestones', id: w.id },
      });
    }
  }

  // 2. Ближайшие неоплаченные платежи Т-Банка (<= 7 дней) и кассовый разрыв на 30 дней
  const urgentDebts = data.debts
    .filter((d) => !d.paid)
    .map((d) => ({ d, diff: daysBetween(today, d.due) }))
    .filter((x) => x.diff <= 7)
    .sort((a, b) => a.diff - b.diff);

  if (urgentDebts.length > 0) {
    const first = urgentDebts[0]!;
    alerts.push({
      id: `risk_debt_${first.d.id}`,
      severity: first.diff <= 3 ? 'critical' : 'warn',
      area: 'Т-Банк',
      title: `${first.d.title} · ${formatMoney(first.d.amtMinor, 'RUB')}`,
      detail:
        first.diff < 0
          ? `Просрочен на ${Math.abs(first.diff)} дн. (${formatShort(first.d.due)})`
          : first.diff === 0
            ? 'Крайний срок сегодня'
            : `Срок через ${first.diff} дн. (${formatShort(first.d.due)})`,
      actionLabel: 'К графику',
      target: { kind: 'task', section: 'finance', id: first.d.id },
    });
  }

  if (money.connected) {
    const burn = computeMonthlyBurnMetrics(
      today,
      money.view.balance.spentMinor,
      money.view.balance.limitMinor,
    );
    const dailyBurn =
      burn.burnPerDayMinor > 0
        ? burn.burnPerDayMinor
        : Math.round(money.view.balance.limitMinor / 30);
    const runway30 = computeCashflowRunway({
      today,
      cardMinor: money.view.balance.cardMinor,
      avgShiftMinor: money.view.lastShift.avgShiftMinor ?? 500_000,
      dailyBurnMinor: dailyBurn,
      npdReserveMinor: 0,
      debts: data.debts,
      horizonDays: 30,
    });
    if (runway30.shortfallMinor > 0 && runway30.firstGapDay) {
      alerts.push({
        id: 'risk_cashflow_30',
        severity: (runway30.daysToGap ?? 30) <= 10 ? 'critical' : 'warn',
        area: 'Касса 30д',
        title: `Кассовый разрыв ${formatMoney(runway30.shortfallMinor, 'RUB')} к ${formatShort(runway30.firstGapDay)}`,
        detail: `Нужен запас ≈ ${runway30.shiftsNeeded} смен Ozon или сокращение трат`,
        actionLabel: 'Радар финансов',
        target: { kind: 'task', section: 'finance', id: 'cashflow' },
      });
    }
  }

  // 3. Японский: пауза 2+ дня подряд или отставание от темпа к JLPT N3
  const jpYesterday = data.jpLog[addDays(today, -1)] ?? 0;
  const jpToday = data.jpLog[today] ?? 0;
  const jpTwoDaysAgo = data.jpLog[addDays(today, -2)] ?? 0;
  const totalHrs = totalJpHours(data);
  if (totalHrs < 950 && jpToday === 0 && jpYesterday === 0 && jpTwoDaysAgo === 0 && Object.keys(data.jpLog).length > 0) {
    alerts.push({
      id: 'risk_jp_gap',
      severity: 'warn',
      area: 'Японский',
      title: 'Пауза в японском 3 дня подряд',
      detail: 'Верни ритм 10 минутами повторов, чтобы не скатиться в хвост Anki',
      actionLabel: '10 мин JP',
      target: { kind: 'jp_card', section: 'japanese', id: 'jp_deck' },
    });
  } else if (totalHrs < 950) {
    let mins14 = 0;
    for (let i = 0; i < 14; i++) {
      mins14 += data.jpLog[addDays(today, -i)] ?? 0;
    }
    const avg14 = Math.round(mins14 / 14);
    const daysToN3 = Math.max(1, daysBetween(today, JLPT_N3_DAY));
    const needMins = Math.ceil(((950 - totalHrs) * 60) / daysToN3);
    if (Object.keys(data.jpLog).length >= 5 && avg14 < needMins * 0.65) {
      alerts.push({
        id: 'risk_jp_pace',
        severity: 'info',
        area: 'Темп JP',
        title: `Темп ${avg14} м/д ниже цели к N3 (~${needMins} м/д)`,
        detail: `Накоплено ${totalHrs} ч из 950 ч`,
        actionLabel: 'Открыть JP',
        target: { kind: 'jp_card', section: 'japanese', id: 'jp_plan' },
      });
    }
  }

  // 4. CRM-воронка .NET: зависшие отклики >= 4 дней без фоллоу-апа
  const staleCrm = data.crm.filter(
    (r) =>
      r.stage !== 'offer' &&
      r.stage !== 'rejected' &&
      daysBetween(r.updatedDay, today) >= 4,
  );
  if (staleCrm.length > 0) {
    alerts.push({
      id: 'risk_crm_stale',
      severity: 'warn',
      area: 'Воронка .NET',
      title: `${staleCrm.length} отклик(ов) без движения 4+ дня`,
      detail: `Начать с: ${staleCrm[0]!.company} (${staleCrm[0]!.stage})`,
      actionLabel: 'В CRM',
      target: { kind: 'net_card', section: 'dotnet', subtab: 'crm', id: staleCrm[0]!.id },
    });
  }

  // 5. Хвост FSRS-карточек (просрочено > 15 или есть хрупкие leeches >= 3)
  const dueNet = data.cards.filter(
    (c) => c.deck === 'net' && ((c.nextReviewAt ?? c.due ?? '') !== '' && (c.nextReviewAt ?? c.due)! <= today),
  ).length;
  const dueJp = data.cards.filter(
    (c) => c.deck === 'jp' && ((c.nextReviewAt ?? c.due ?? '') !== '' && (c.nextReviewAt ?? c.due)! <= today),
  ).length;
  const leeches = data.cards.filter((c) => isLeechCard(c)).length;

  if (dueNet + dueJp >= 15) {
    alerts.push({
      id: 'risk_fsrs_backlog',
      severity: 'warn',
      area: 'FSRS',
      title: `Накопилось ${dueNet + dueJp} карт к повтору (.NET ${dueNet} · JP ${dueJp})`,
      detail: leeches > 0 ? `Из них ${leeches} хрупких (3+ срыва)` : 'Разбери 10–15 карт, чтобы не растить хвост',
      actionLabel: dueJp > dueNet ? 'Колода JP' : 'Колода .NET',
      target:
        dueJp > dueNet
          ? { kind: 'jp_card', section: 'japanese', id: 'jp_deck' }
          : { kind: 'net_card', section: 'dotnet', subtab: 'deck', id: 'net_deck' },
    });
  } else if (leeches >= 3) {
    alerts.push({
      id: 'risk_fsrs_leeches',
      severity: 'info',
      area: 'Хрупкие FSRS',
      title: `${leeches} хрупких карточек (3+ срыва)`,
      detail: 'Прогони в симуляторе или переформулируй через техпробелы',
      actionLabel: 'Разобрать',
      target: { kind: 'net_card', section: 'dotnet', subtab: 'deck', id: 'leeches' },
    });
  }

  // 6. Карантин 72ч: хотелка, которая уже отлежалась 72 часа
  const readyWish = data.wishes.find((w) => nowMs - w.startedAt >= 72 * 3600_000);
  if (readyWish) {
    alerts.push({
      id: `risk_wish_${readyWish.id}`,
      severity: 'info',
      area: 'Карантин 72ч',
      title: `72ч истекли: «${readyWish.text}»`,
      detail: 'Реши на холодную голову: купить в лимите или удалить',
      actionLabel: 'В финансы',
      target: { kind: 'task', section: 'finance', id: readyWish.id },
    });
  }

  // 7. Просадка ритма 3 дня подряд → ссылка на антикризисные протоколы
  const totalHabits = Math.max(1, data.habitItems.length);
  const zeroStreak = [1, 2, 3].every((offset) => (data.habits[addDays(today, -offset)]?.length ?? 0) === 0);
  const hasAnyHistory = Object.keys(data.habits).length >= 3;
  if (hasAnyHistory && zeroStreak && (data.habits[today]?.length ?? 0) < totalHabits) {
    alerts.push({
      id: 'risk_rhythm_slump',
      severity: 'warn',
      area: 'Ритм',
      title: 'Просадка ритма 3 дня — включи протокол мягкого возврата',
      detail: 'Не пытайся догнать всё сразу: 10 мин повторов и режим «Выжат»',
      actionLabel: 'Протоколы',
      target: { kind: 'milestone', section: 'projects', subtab: 'emergency', id: 'em2' },
    });
  }

  // Сортировка: critical → warn → info
  const weight: Record<RiskSeverity, number> = { critical: 0, warn: 1, info: 2 };
  return alerts.sort((a, b) => weight[a.severity] - weight[b.severity]);
}

/** Единственное главное действие прямо сейчас с учётом режима дня, бюджета времени и рисков. */
export function computeNextBestAction(opts: {
  readonly today: Ymd;
  readonly data: UiData;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly dayMode: DayMode;
  readonly risks: readonly RiskAlert[];
}): NextBestAction {
  const { today, data, dayMode, risks } = opts;
  const budget = data.now.budget;
  const shortSlot = dayMode === 'low' || dayMode === 'shift' || budget === 'm30';

  // Приоритет 1: Критический риск (окно JP28 <= 7д или срочный платёж Т-Банка <= 3д)
  const critical = risks.find((r) => r.severity === 'critical');
  if (critical) {
    return {
      id: `nba_${critical.id}`,
      title: critical.title,
      reason: `Критический риск · ${critical.detail}`,
      durationMin: shortSlot ? 15 : 25,
      timerMode: 'focus',
      ctaLabel: critical.actionLabel,
      target: critical.target,
    };
  }

  // Приоритет 2: Закреплённая задача пользователя в «Сейчас»
  const openTasks = openTasksSorted(data.tasks);
  const pinned = data.now.pinned ? openTasks.find((t) => t.id === data.now.pinned) : undefined;
  if (pinned) {
    return {
      id: `nba_pinned_${pinned.id}`,
      title: pinned.text,
      reason: pinned.due ? `Закреплено в фокусе · срок ${formatShort(pinned.due)}` : 'Закреплено вами в фокусе',
      durationMin: shortSlot ? 20 : budget === 'h3' ? 45 : 30,
      timerMode: 'focus',
      ctaLabel: 'В фокус',
      target: { kind: 'task', section: '', id: pinned.id },
    };
  }

  // Приоритет 3: Короткий режим / смена / выжат → минимальная доза JP или FSRS
  const jpToday = data.jpLog[today] ?? 0;
  if (shortSlot) {
    if (jpToday < 15) {
      return {
        id: 'nba_short_jp',
        title: '15 минут японского (повторы FSRS без новых карт)',
        reason: dayMode === 'shift' ? 'День смены — держим цепочку без перегруза' : 'Короткое окно — сохраняем ритм N3',
        durationMin: 15,
        timerMode: 'jp',
        ctaLabel: 'Открыть JP',
        target: { kind: 'jp_card', section: 'japanese', id: 'jp_deck' },
      };
    }
    return {
      id: 'nba_short_net',
      title: '10 карточек .NET в «Режиме автобуса»',
      reason: 'Короткий повтор FSRS + закрепление слабых тем',
      durationMin: 15,
      timerMode: 'net',
      ctaLabel: 'В колоду .NET',
      target: { kind: 'net_card', section: 'dotnet', subtab: 'deck', id: 'net_deck' },
    };
  }

  // Приоритет 4: Обычный день — японский ещё не сделан сегодня
  if (jpToday < 30 && totalJpHours(data) < 950) {
    return {
      id: 'nba_daily_jp',
      title: 'Утренний слот японского: 45 мин (грамматика + FSRS)',
      reason: `Сегодня ${jpToday} мин · цель 950 ч до JLPT N3`,
      durationMin: 45,
      timerMode: 'jp',
      ctaLabel: 'В Японский',
      target: { kind: 'jp_card', section: 'japanese', id: 'jp_plan' },
    };
  }

  // Приоритет 5: Незакрытые техпробелы .NET или Live Code Review
  const openGaps = data.techGaps.filter((g) => !g.done);
  if (openGaps.length > 0) {
    return {
      id: `nba_gap_${openGaps[0]!.id}`,
      title: `Закрыть техпробел .NET: ${openGaps[0]!.text}`,
      reason: `Открыто ${openGaps.length} пробел(ов) · ускоряет выход на оффер Middle`,
      durationMin: 30,
      timerMode: 'net',
      ctaLabel: 'В .NET',
      target: { kind: 'net_card', section: 'dotnet', subtab: 'sim', id: openGaps[0]!.id },
    };
  }

  // Приоритет 6: Ближайшая открытая задача или шаг Мастер-плана JP28
  if (openTasks.length > 0) {
    const first = openTasks[0]!;
    return {
      id: `nba_task_${first.id}`,
      title: first.text,
      reason: first.due ? `Ближайшая задача · до ${formatShort(first.due)}` : 'Следующая задача в списке',
      durationMin: 30,
      timerMode: 'focus',
      ctaLabel: 'В фокус',
      target: { kind: 'task', section: '', id: first.id },
    };
  }

  return {
    id: 'nba_master_step',
    title: 'Закрыть 1 шаг Мастер-плана JP28 или 1 кейс Code Review',
    reason: 'Все срочные дела закрыты — двигаем стратегический маршрут к вылету',
    durationMin: 30,
    timerMode: 'net',
    ctaLabel: 'Мастер-план',
    target: { kind: 'milestone', section: 'projects', id: 'proj_jp28_master' },
  };
}

/** Сводка факт-vs-план за последние 7 дней для модалки «Недельный аудит». */
export function computeWeeklyAuditMetrics(opts: {
  readonly today: Ymd;
  readonly data: UiData;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly activeRisksCount: number;
}): WeeklyAuditMetrics {
  const { today, data, money, activeRisksCount } = opts;

  let jpWeekMins = 0;
  let jpDaysActive7d = 0;
  let flashReviewed7d = 0;
  let focusMinutes7d = 0;
  let habitDoneTotal = 0;
  const habitCount = Math.max(1, data.habitItems.length);

  for (let i = 0; i < 7; i++) {
    const day = addDays(today, -i);
    const jm = data.jpLog[day] ?? 0;
    jpWeekMins += jm;
    if (jm > 0) jpDaysActive7d += 1;
    flashReviewed7d += data.flashLog[day] ?? 0;
    focusMinutes7d += data.focus[day] ?? 0;
    habitDoneTotal += Math.min(habitCount, data.habits[day]?.length ?? 0);
  }

  const jpTotalHours = totalJpHours(data);
  const daysToN3 = Math.max(7, daysBetween(today, JLPT_N3_DAY));
  const jpTargetWeekHours =
    jpTotalHours >= 950
      ? 3
      : Math.round((((950 - jpTotalHours) / daysToN3) * 7) * 10) / 10;

  const coeJpy = money.connected ? Math.max(0, money.view.balance.savingsJpy) : 0;
  const coePct = Math.min(100, Math.round((coeJpy / COE_TARGET_JPY) * 100));

  const debtMinor = money.connected ? Math.max(0, money.view.balance.debtMinor) : BASE_DEBT_MINOR;
  const debtPaidPct = Math.min(
    100,
    Math.max(0, Math.round(((BASE_DEBT_MINOR - debtMinor) / BASE_DEBT_MINOR) * 100)),
  );

  const crmActive = data.crm.filter((r) => r.stage !== 'rejected' && r.stage !== 'offer').length;
  const crmStale = data.crm.filter(
    (r) => r.stage !== 'rejected' && r.stage !== 'offer' && daysBetween(r.updatedDay, today) >= 4,
  ).length;

  const docsTotal = data.docChecklist.length;
  const docsReady = data.docChecklist.filter(
    (d) => d.status === 'ready' || d.status === 'submitted',
  ).length;

  return {
    daysToFlight: Math.max(0, daysBetween(today, FLIGHT_TARGET_DAY)),
    coeJpy,
    coePct,
    debtMinor,
    debtPaidPct,
    jpWeekMins,
    jpWeekHours: Math.round((jpWeekMins / 60) * 10) / 10,
    jpTargetWeekHours,
    jpTotalHours,
    jpDaysActive7d,
    flashReviewed7d,
    leechCardsCount: data.cards.filter((c) => isLeechCard(c)).length,
    openTechGaps: data.techGaps.filter((g) => !g.done).length,
    crmActive,
    crmStale,
    habitAvgPct7d: Math.round((habitDoneTotal / (7 * habitCount)) * 100),
    focusMinutes7d,
    docsReady,
    docsTotal,
    docsReadyPct: docsTotal > 0 ? Math.round((docsReady / docsTotal) * 100) : 0,
    activeRisksCount,
  };
}
