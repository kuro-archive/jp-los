import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, type AppState } from '../../src/domain/types';
import { sanitizeStateForPublic } from '../../src/store/privacy';
import { formatAiModelLabel, formatAiSourceLabel } from '../../src/ui/dash/aiClient';
import { computeUiDiff, EMPTY_DATA, readUiData, type UiData } from '../../src/ui/dash/data';
import {
  buildMentorContext,
  generateMentorNudgeOffline,
  MENTOR_MAX_MEMORIES,
  mergeMentorMemories,
} from '../../src/ui/dash/mentorContext';
import type { MoneyPort } from '../../src/ui/dash/model';
import { computeRiskRadar } from '../../src/ui/dash/riskRadar';
import {
  buildTelegramContextFromState,
  escapeTelegramHtml,
  formatTelegramNudgeHtml,
  vladivostokYmd,
} from '../../src/sync/telegramNudge';

function makeMockMoney(): Pick<MoneyPort, 'connected' | 'view'> {
  return {
    connected: true,
    view: {
      balance: {
        cardMinor: 1_500_000,
        savingsJpy: 350_000,
        savingsMinor: 21_700_000,
        debtMinor: 4_000_000,
        netMinor: 19_200_000,
        spentMinor: 900_000,
        limitMinor: 3_500_000,
        monthDaysLeft: 12,
        rateRubPerJpy: 0.62,
      },
      events: [],
      deadlines: [],
      recent: [],
      lastShift: { amountText: '5000', hoursText: '12', avgShiftMinor: 500_000 },
    } as unknown as MoneyPort['view'],
  };
}

function makeEmptyAppState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      baseCur: 'RUB',
      rates: [{ cur: 'JPY', asOf: '2026-12-01', rateMicro: 620_000 }],
      monthlyExpenseLimit: 3_500_000,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    items: {},
    containers: {},
    rules: {},
    accounts: {},
    movements: {},
    events: {},
    docs: {},
  };
}

describe('JP28 full-context Mentor & Telegram nudge', () => {
  it('builds privacy-safe context digest without leaking CRM company names', () => {
    const today = '2026-12-13';
    const data: UiData = {
      ...EMPTY_DATA,
      crm: [
        {
          id: 'crm1',
          company: 'SecretCorp LLC',
          channel: 'hh.ru',
          salary: '220k',
          stage: 'hr',
          updatedDay: '2026-12-01',
          note: 'private recruiter note',
        },
      ],
      debts: [
        {
          id: 'd1',
          title: 'Т-Банк Декабрь',
          deadlineLabel: 'до 15.12',
          due: '2026-12-15',
          amtMinor: 750_000,
          paid: false,
        },
      ],
      techGaps: [{ id: 'g1', text: 'EF Core compiled queries', done: false }],
      lessonProgress: {
        jp_l1: { doneAt: '2026-12-10' },
        jp_l2: { doneAt: '2026-12-11' },
        net_b1: { doneAt: '2026-12-12', quizScore: 90 },
      },
      examHistory: [
        { id: 'ex1', track: 'jlpt_n5', day: '2026-12-10', score: 9, total: 12, passed: true },
        { id: 'ex2', track: 'itpec_fe', day: '2026-12-11', score: 15, total: 21, passed: true },
      ],
    };
    const money = makeMockMoney();
    const risks = computeRiskRadar({ today, nowMs: Date.now(), data, money, dayMode: 'normal' });
    const ctx = buildMentorContext({ today, data, money, dayMode: 'normal', risks });

    expect(ctx.crmStale).toBe(1);
    expect(ctx.jpLessonsDone).toBe(2);
    expect(ctx.dotnetBlocksDone).toBe(1);
    expect(ctx.nextDebtDays).toBe(2);
    expect(ctx.lastJlptPct).toBe(75);
    expect(ctx.lastItpecPct).toBe(71);
    expect(JSON.stringify(ctx)).not.toContain('SecretCorp');
    expect(JSON.stringify(ctx)).not.toContain('private recruiter note');
  });

  it('generates distinct offline nudges for calm, tough, and crisis tones', () => {
    const today = '2026-12-13';
    const money = makeMockMoney();
    const risks = computeRiskRadar({ today, nowMs: Date.now(), data: EMPTY_DATA, money, dayMode: 'normal' });
    const context = buildMentorContext({ today, data: EMPTY_DATA, money, dayMode: 'normal', risks });

    const tough = generateMentorNudgeOffline({ tone: 'tough', question: 'Пинок на сегодня', context });
    const crisis = generateMentorNudgeOffline({ tone: 'crisis', question: 'Я выжат', context });
    const calm = generateMentorNudgeOffline({ tone: 'calm', question: 'План дня', context });

    expect(tough.actions.length).toBeGreaterThanOrEqual(2);
    expect(crisis.actions.length).toBeLessThanOrEqual(2);
    expect(crisis.headline).toContain('Антикризис');
    expect(calm.realityCheck).toContain('До вылета');
  });

  it('computes Vladivostok date, escapes HTML safely, and formats Telegram message from AppState', () => {
    // 2026-12-12 22:30 UTC === 2026-12-13 08:30 Asia/Vladivostok (UTC+10)
    expect(vladivostokYmd(new Date('2026-12-12T22:30:00Z'))).toBe('2026-12-13');
    expect(escapeTelegramHtml('<a & b>')).toBe('&lt;a &amp; b&gt;');

    const state = makeEmptyAppState();
    const { context } = buildTelegramContextFromState(state, '2026-12-13', Date.UTC(2026, 11, 13));
    const response = generateMentorNudgeOffline({
      tone: 'tough',
      question: 'Утренний пинок',
      context,
    });
    const html = formatTelegramNudgeHtml({
      slot: 'morning',
      tone: 'tough',
      context,
      response,
      appUrl: 'https://kuro-archive.github.io/jp-los/',
      usedAi: false,
    });

    expect(html).toContain('Утренний пинок JP28');
    expect(html).toContain('https://kuro-archive.github.io/jp-los/');
    expect(html).toContain('План на сейчас:');
  });

  it('deduplicates and caps Mentor memories, persists them in UiData, and wipes them on public sanitize', () => {
    const first = mergeMentorMemories([], ['Работаю в сменах 2/2', 'работаю в сменах 2/2!'], 'user', 1000);
    expect(first.added).toHaveLength(1);
    expect(first.next).toHaveLength(1);

    // Fill beyond cap: user facts must be preserved over older auto facts
    const manyAuto = Array.from({ length: MENTOR_MAX_MEMORIES + 4 }, (_, i) => `Авто-факт номер ${i + 1}`);
    const capped = mergeMentorMemories(first.next, manyAuto, 'auto', 2000);
    expect(capped.next).toHaveLength(MENTOR_MAX_MEMORIES);
    expect(capped.next.some((f) => f.source === 'user' && f.text === 'Работаю в сменах 2/2')).toBe(true);

    // Persist into AppState.docs and verify round-trip + sanitizeStateForPublic
    let state = makeEmptyAppState();
    const memDocs = computeUiDiff(state, 'mentorMemories', first.next, 'dev1');
    const histDocs = computeUiDiff(
      state,
      'mentorHistory',
      [
        { id: 'mt1', role: 'user', text: 'Личный вопрос про долг', at: 1000 },
        {
          id: 'mt2',
          role: 'mentor',
          text: 'Конкретный разбор по долгу',
          at: 1001,
          provider: 'groq',
          model: 'openai/gpt-oss-120b',
        },
      ],
      'dev1',
    );
    state = {
      ...state,
      docs: Object.fromEntries([...memDocs, ...histDocs].map((d) => [d.id, d])),
    };

    const loaded = readUiData(state);
    expect(loaded.mentorMemories).toHaveLength(1);
    expect(loaded.mentorHistory).toHaveLength(2);
    expect(loaded.mentorHistory[1]?.model).toBe('openai/gpt-oss-120b');

    const sanitized = sanitizeStateForPublic(state, 'dev1');
    const afterSanitize = readUiData(sanitized);
    expect(afterSanitize.mentorMemories).toHaveLength(0);
    expect(afterSanitize.mentorHistory).toHaveLength(0);
  });

  it('formats AI provider and model labels concisely without noisy prefixes', () => {
    expect(formatAiModelLabel('openai/gpt-oss-120b')).toBe('gpt-oss-120b');
    expect(formatAiModelLabel('@cf/openai/gpt-oss-120b')).toBe('gpt-oss-120b');
    expect(formatAiModelLabel('@cf/qwen/qwen3.8-27b')).toBe('qwen3.8-27b');
    expect(formatAiSourceLabel('groq', 'openai/gpt-oss-120b')).toBe('Groq · gpt-oss-120b');
    expect(formatAiSourceLabel('cloudflare-ai', '@cf/openai/gpt-oss-120b')).toBe('Cloudflare AI · gpt-oss-120b');
    expect(formatAiSourceLabel('gemini', null)).toBe('Gemini');
  });
});
