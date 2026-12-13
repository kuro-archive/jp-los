// ══════════════════════════════════════════════════════════════════════════════
// СБОРЩИК КОНТЕКСТА И ФОРМАТТЕР TELEGRAM-ПИНКА ИЗ СНИМКА GIST (AppState)
// • Переиспользует единую математику балансов, рисков и Наставника JP28.
// • Работает в Node.js (GitHub Actions) без браузерного DOM и без сервера.
// ══════════════════════════════════════════════════════════════════════════════

import { accountBalances, totals } from '../domain/selectors';
import type { AppState } from '../domain/types';
import { readUiData } from '../ui/dash/data';
import { resolveDayMode, type DayMode } from '../ui/dash/dayMode';
import {
  buildMentorContext,
  type MentorCoachResponse,
  type MentorContextDigest,
  type MentorTone,
} from '../ui/dash/mentorContext';
import type { MoneyPort, Ymd } from '../ui/dash/model';
import { computeRiskRadar, type RiskAlert } from '../ui/dash/riskRadar';

export type NudgeSlot = 'morning' | 'evening';

/** Текущая дата YYYY-MM-DD в часовом поясе Владивостока (UTC+10). */
export function vladivostokYmd(now: Date = new Date()): Ymd {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Vladivostok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function vladivostokHour(now: Date = new Date()): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Vladivostok',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  const parsed = Number.parseInt(h, 10);
  return Number.isFinite(parsed) ? parsed : 9;
}

export function buildMoneySnapshotFromAppState(
  state: AppState,
  today: Ymd,
): Pick<MoneyPort, 'connected' | 'view'> {
  const bals = accountBalances(state);
  const tot = totals(state);
  const monthPrefix = today.slice(0, 7);

  let savingsJpy = 0;
  for (const a of Object.values(state.accounts)) {
    if (!a.del && a.kind === 'savings' && a.cur === 'JPY') {
      savingsJpy += Math.max(0, bals.get(a.id) ?? 0);
    }
  }

  let spentMinor = 0;
  let shiftSum = 0;
  let shiftCount = 0;
  let shiftsToday = 0;
  for (const m of Object.values(state.movements)) {
    if (m.del) continue;
    if (m.kind === 'out' && m.day.startsWith(monthPrefix)) {
      spentMinor += m.amt;
    }
    if (m.kind === 'in' && m.category === 'shift') {
      shiftSum += m.amt;
      shiftCount += 1;
      if (m.day === today) shiftsToday += 1;
    }
  }

  const avgShiftMinor = shiftCount > 0 ? Math.round(shiftSum / shiftCount) : 500_000;
  const limitMinor = state.meta.monthlyExpenseLimit || 3_500_000;

  return {
    connected: true,
    view: {
      balance: {
        cardMinor: tot.operating,
        savingsJpy,
        savingsMinor: tot.savings,
        debtMinor: tot.debt,
        netMinor: tot.net,
        spentMinor,
        limitMinor,
        monthDaysLeft: 15,
        rateRubPerJpy: 0.62,
      },
      events: shiftsToday > 0
        ? [{ id: 'shift_today', day: today, kind: 'shift', label: 'Смена' }]
        : [],
      deadlines: [],
      recent: [],
      lastShift: {
        amountText: String(Math.round(avgShiftMinor / 100)),
        hoursText: '12',
        avgShiftMinor,
      },
    } as unknown as MoneyPort['view'],
  };
}

export function buildTelegramContextFromState(
  state: AppState,
  today: Ymd,
  nowMs: number = Date.now(),
): {
  readonly context: MentorContextDigest;
  readonly risks: readonly RiskAlert[];
  readonly dayMode: DayMode;
} {
  const data = readUiData(state);
  const money = buildMoneySnapshotFromAppState(state, today);
  const hasShiftToday = money.view.events.some((e) => e.day === today && e.kind === 'shift');
  const dayMode = resolveDayMode(today, data.dayModes, data.rhythmShiftDays, hasShiftToday);
  const risks = computeRiskRadar({ today, nowMs, data, money, dayMode });
  const context = buildMentorContext({ today, data, money, dayMode, risks });
  return { context, risks, dayMode };
}

export function escapeTelegramHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function formatTelegramNudgeHtml(opts: {
  readonly slot: NudgeSlot;
  readonly tone: MentorTone;
  readonly context: MentorContextDigest;
  readonly response: MentorCoachResponse;
  readonly appUrl: string;
  readonly usedAi: boolean;
}): string {
  const { slot, tone, context, response, appUrl, usedAi } = opts;
  const slotTitle = slot === 'evening' ? 'Вечерний чекин JP28' : 'Утренний пинок JP28';
  const toneLabel =
    tone === 'tough' ? 'Жёсткий' : tone === 'crisis' ? 'Антикризис' : 'Спокойный';

  const lines: string[] = [
    `<b>静 · ${escapeTelegramHtml(slotTitle)}</b> (${escapeTelegramHtml(context.today)})`,
    `<i>До вылета ${context.daysToFlight} дн. · ${toneLabel} · ${usedAi ? 'Gemini' : 'Офлайн-ядро'}</i>`,
    '',
    `<b>${escapeTelegramHtml(response.headline)}</b>`,
    escapeTelegramHtml(response.realityCheck),
  ];

  if (response.warning.trim()) {
    lines.push('', `⚠️ <b>Риск:</b> ${escapeTelegramHtml(response.warning)}`);
  }

  if (response.actions.length > 0) {
    lines.push('', '<b>План на сейчас:</b>');
    response.actions.slice(0, 3).forEach((act, i) => {
      lines.push(
        `${i + 1}. ${escapeTelegramHtml(act.title)} <i>(${act.durationMin} мин)</i>`,
      );
    });
  }

  lines.push(
    '',
    `<code>Долг ${context.debtPaidPct}% | CoE ${context.coePct}% | JP 7д ${context.jpWeekHours}/${context.jpTargetWeekHours}ч | FSRS ${context.jpDueCards + context.dotnetDueCards} | Ритм ${context.habitAvgPct7d}%</code>`,
  );

  if (response.followUp.trim()) {
    lines.push('', `<i>${escapeTelegramHtml(response.followUp)}</i>`);
  }

  const safeUrl = appUrl.trim();
  if (safeUrl.startsWith('https://')) {
    lines.push('', `<a href="${escapeTelegramHtml(safeUrl)}">Открыть Life OS →</a>`);
  }

  return lines.join('\n');
}
