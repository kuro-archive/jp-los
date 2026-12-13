// ══════════════════════════════════════════════════════════════════════════════
// АВТОНОМНЫЙ TELEGRAM-ПИНОК ЧЕРЕЗ GITHUB ACTIONS (0 ₽, БЕЗ СЕРВЕРА)
// Запуск: npx tsx scripts/telegram-nudge.ts
// Читает jp-los-state.json из приватного GitHub Gist, собирает срез всех
// 6 контуров JP28, при наличии GEMINI_API_KEY генерирует персональный пинок
// через gemini-4-hydrogen (иначе использует офлайн-движок) и шлёт в Telegram.
// ══════════════════════════════════════════════════════════════════════════════

import { GoogleGenAI, Type } from '@google/genai';
import type { AppState } from '../src/domain/types';
import {
  generateMentorNudgeOffline,
  type MentorCoachResponse,
  type MentorContextDigest,
  type MentorTone,
} from '../src/ui/dash/mentorContext';
import {
  buildTelegramContextFromState,
  formatTelegramNudgeHtml,
  vladivostokHour,
  vladivostokYmd,
  type NudgeSlot,
} from '../src/sync/telegramNudge';

const MODEL = 'gemini-4-hydrogen';
const GIST_FILENAME = 'jp-los-state.json';

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function loadStateFromGist(gistId: string, token: string): Promise<AppState> {
  const res = await fetchWithTimeout(
    `https://api.github.com/gists/${encodeURIComponent(gistId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'jp-los-telegram-nudge',
      },
    },
  );
  if (!res.ok) {
    throw new Error(`GitHub Gist API вернул HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };
  const file = payload.files?.[GIST_FILENAME];
  if (!file) {
    throw new Error(`Файл ${GIST_FILENAME} не найден в указанном Gist.`);
  }
  let rawContent = file.content ?? '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetchWithTimeout(file.raw_url, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'jp-los-telegram-nudge' },
    });
    if (!rawRes.ok) throw new Error(`Не удалось скачать raw_url Gist (HTTP ${rawRes.status})`);
    rawContent = await rawRes.text();
  }
  return JSON.parse(rawContent) as AppState;
}

async function generateGeminiNudge(opts: {
  apiKey: string;
  slot: NudgeSlot;
  tone: MentorTone;
  context: MentorContextDigest;
}): Promise<MentorCoachResponse> {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey });
  const slotInstruction =
    opts.slot === 'evening'
      ? 'Сейчас вечер во Владивостоке (около 21:30). Подведи честный итог дня по факту (jpTodayMin, привычки, риски) и предложи 1–2 лёгких действия на остаток вечера или старт завтрашнего утра.'
      : 'Сейчас утро во Владивостоке (около 08:30). Задай главный фокус дня, вскрой главную просадку и дай 2–3 точечных шага на сегодня с минутами.';
  const toneInstruction =
    opts.tone === 'tough'
      ? 'Тон: жёсткий, но конструктивный пинок — без воды, по цифрам, бодряще.'
      : opts.tone === 'crisis'
        ? 'Тон: бережный антикризис — минимум выживания 10–15 минут.'
        : 'Тон: спокойный прагматичный стратег.';

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      slotInstruction,
      toneInstruction,
      `Срез системы JP28:\n${JSON.stringify(opts.context, null, 2)}`,
    ].join('\n\n'),
    config: {
      systemInstruction:
        'Ты личный наставник цели JP28 (переезд в Японию к 01.10.2028) в Telegram. Пиши коротко, ёмко, по-русски, строго по переданным цифрам в формате JSON — чтобы сообщение удобно читалось с экрана телефона за 15 секунд.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          realityCheck: { type: Type.STRING },
          warning: { type: Type.STRING },
          actions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                durationMin: { type: Type.INTEGER },
                timerMode: { type: Type.STRING },
                section: { type: Type.STRING },
              },
              required: ['title', 'durationMin', 'timerMode', 'section'],
            },
          },
          followUp: { type: Type.STRING },
        },
        required: ['headline', 'realityCheck', 'warning', 'actions', 'followUp'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '').trim()) as MentorCoachResponse;
  return {
    headline: cleanStr(parsed.headline, 140),
    realityCheck: cleanStr(parsed.realityCheck, 550),
    warning: cleanStr(parsed.warning, 240),
    actions: Array.isArray(parsed.actions)
      ? parsed.actions.slice(0, 3).map((a) => ({
          title: cleanStr(a?.title, 150),
          durationMin: Math.min(90, Math.max(5, Number(a?.durationMin) || 20)),
          timerMode: a?.timerMode === 'jp' || a?.timerMode === 'net' ? a.timerMode : 'focus',
          section:
            a?.section === 'finance' ||
            a?.section === 'dotnet' ||
            a?.section === 'japanese' ||
            a?.section === 'projects' ||
            a?.section === 'study'
              ? a.section
              : '',
        }))
      : [],
    followUp: cleanStr(parsed.followUp, 220),
  };
}

async function sendTelegramMessage(botToken: string, chatId: string, html: string): Promise<void> {
  const res = await fetchWithTimeout(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    },
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Telegram API вернул HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function main(): Promise<void> {
  const gistToken = process.env.GIST_TOKEN?.trim() ?? '';
  const gistId = process.env.GIST_ID?.trim() ?? '';
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim() ?? '';
  const geminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const appUrl = process.env.APP_URL?.trim() || 'https://kuro-archive.github.io/jp-los/';

  if (!gistToken || !gistId || !tgToken || !tgChatId) {
    console.log(
      '[telegram-nudge] Секреты GIST_TOKEN / GIST_ID / TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID ещё не настроены — пропуск без ошибки.',
    );
    return;
  }

  const now = new Date();
  const today = vladivostokYmd(now);
  const slotEnv = (process.env.NUDGE_SLOT ?? 'auto').trim();
  const slot: NudgeSlot =
    slotEnv === 'morning' || slotEnv === 'evening'
      ? slotEnv
      : vladivostokHour(now) >= 16
        ? 'evening'
        : 'morning';

  const toneEnv = (process.env.NUDGE_TONE ?? 'tough').trim();
  const tone: MentorTone =
    toneEnv === 'calm' || toneEnv === 'crisis' || toneEnv === 'tough' ? toneEnv : 'tough';

  const state = await loadStateFromGist(gistId, gistToken);
  const { context } = buildTelegramContextFromState(state, today, now.getTime());

  let reply: MentorCoachResponse;
  let usedAi = false;

  if (geminiKey) {
    try {
      reply = await generateGeminiNudge({ apiKey: geminiKey, slot, tone, context });
      usedAi = true;
    } catch (err) {
      console.warn('[telegram-nudge] Gemini недоступен, переходим на офлайн-генератор:', err);
      reply = generateMentorNudgeOffline({
        tone,
        question: slot === 'evening' ? 'Итог дня и мягкий план на завтра' : 'Утренний пинок на сегодня',
        context,
      });
    }
  } else {
    reply = generateMentorNudgeOffline({
      tone,
      question: slot === 'evening' ? 'Итог дня и мягкий план на завтра' : 'Утренний пинок на сегодня',
      context,
    });
  }

  const html = formatTelegramNudgeHtml({
    slot,
    tone,
    context,
    response: reply,
    appUrl,
    usedAi,
  });

  await sendTelegramMessage(tgToken, tgChatId, html);
  console.log(`[telegram-nudge] Отправлено (${slot}, ${tone}, ai=${usedAi}) за ${today}.`);
}

main().catch((err) => {
  console.error('[telegram-nudge] Ошибка:', err);
  process.exitCode = 1;
});
