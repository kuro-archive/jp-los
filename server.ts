import express, { type Request, type Response, type NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MODEL = 'gemini-4-hydrogen';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

// Базовые заголовки безопасности и allowlist CORS (для работы AI-прокси с GitHub Pages)
const DEFAULT_CORS_ORIGINS = [
  'https://kuro-archive.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];
const ALLOWED_CORS_ORIGINS = new Set(
  [
    ...DEFAULT_CORS_ORIGINS,
    ...(process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ],
);

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = req.headers.origin;
  if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '3600');
  }
  if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
    res.status(204).end();
    return;
  }
  next();
});

// Лёгкий in-memory rate limiter для /api/* (60 запросов / 5 мин на IP)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX = 60;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimitApi(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'local';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  if (bucket.count >= RATE_MAX) {
    res.status(429).json({ error: 'Слишком много запросов к API. Подождите пару минут.' });
    return;
  }
  bucket.count += 1;
  next();
}

app.use('/api', rateLimitApi);

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNum(value: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseJsonResponse<T>(text: string | undefined): T {
  if (!text) throw new Error('Модель вернула пустой ответ.');
  const trimmed = text.trim();
  return JSON.parse(trimmed) as T;
}

// ── 1. Статус AI-тренера ─────────────────────────────────────────────────────
app.get('/api/coach/status', (_req: Request, res: Response) => {
  res.json({
    available: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: MODEL,
  });
});

// ── 2. AI-тимлид .NET (Code Review / Три почему / Карточка) ──────────────────
app.post('/api/coach/dotnet', async (req: Request, res: Response) => {
  const ai = createAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI-тренер сейчас отключён на сервере (GEMINI_API_KEY не задан). Все офлайн-тренажёры работают автономно.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const modeRaw = cleanStr(body.mode, 16);
  const mode: 'cr' | 'why' | 'card' =
    modeRaw === 'cr' || modeRaw === 'why' || modeRaw === 'card' ? modeRaw : 'card';
  const promptText = cleanStr(body.prompt, 3000);
  const reference = cleanStr(body.reference, 3000);
  const userAnswer = cleanStr(body.userAnswer, 4000);
  const topic = cleanStr(body.topic, 160);

  if (!promptText || !userAnswer) {
    res.status(400).json({ error: 'Нужны вопрос/код и ваш ответ для проверки.' });
    return;
  }

  const modeHint =
    mode === 'cr'
      ? 'Это раунд Live Code Review на Middle/Senior .NET собеседовании. Оцени, нашёл ли кандидат критические баги, проблемы с памятью/транзакциями/конкурентностью/безопасностью и предложил ли корректный фикс.'
      : mode === 'why'
        ? 'Это раунд «Три почему» на .NET собеседовании. Оцени глубину понимания внутренних механизмов CLR, EF Core, ASP.NET Core, PostgreSQL и архитектурных компромиссов.'
        : 'Это ответ по карточке .NET/C#. Проверь точность, практическую полноту и укажи, на чём кандидат может посыпаться при уточняющих вопросах.';

  const contents = [
    `Режим: ${modeHint}`,
    topic ? `Тема: ${topic}` : '',
    `Задание / вопрос:\n${promptText}`,
    reference ? `Эталонный конспект (не цитируй дословно, используй как ориентир):\n${reference}` : '',
    `Ответ кандидата:\n${userAnswer}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction:
          'Ты строгий, но доброжелательный Senior/Staff .NET Team Lead, который готовит кандидата к Middle+ офферу. Отвечай строго по-русски, конкретно, без воды. Оценивай честно по шкале 0–10. В suggestedGaps верни 0–3 коротких технических пробела (до 80 символов каждый), которые стоит доучить и положить в FSRS-колоду.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER, description: 'Оценка ответа от 0 до 10' },
            verdict: { type: Type.STRING, description: 'Краткий вердикт в 1–2 предложения' },
            strengths: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Что кандидат объяснил верно (1–3 пункта)',
            },
            missed: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Что упущено или неточно (1–4 пункта)',
            },
            followUpQuestion: {
              type: Type.STRING,
              description: 'Один каверзный уточняющий вопрос собеседующего на глубину',
            },
            suggestedGaps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '0–3 коротких пробела для добавления в TechGaps',
            },
          },
          required: ['score', 'verdict', 'strengths', 'missed', 'followUpQuestion', 'suggestedGaps'],
        },
      },
    });

    const parsed = parseJsonResponse<{
      score: number;
      verdict: string;
      strengths: string[];
      missed: string[];
      followUpQuestion: string;
      suggestedGaps: string[];
    }>(response.text);

    res.json({
      score: cleanNum(parsed.score, 0, 10, 5),
      verdict: cleanStr(parsed.verdict, 400),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4).map((s) => cleanStr(s, 220)) : [],
      missed: Array.isArray(parsed.missed) ? parsed.missed.slice(0, 5).map((s) => cleanStr(s, 240)) : [],
      followUpQuestion: cleanStr(parsed.followUpQuestion, 300),
      suggestedGaps: Array.isArray(parsed.suggestedGaps)
        ? parsed.suggestedGaps.slice(0, 3).map((s) => cleanStr(s, 110)).filter(Boolean)
        : [],
    });
  } catch (err) {
    console.error('[coach/dotnet]', err);
    res.status(502).json({
      error: 'Не удалось получить разбор от AI-тренера. Попробуйте ещё раз чуть позже.',
    });
  }
});

// ── 3. AI-сэнсэй японского (N5–N3 проверка фраз и ролевые диалоги) ──────────
const ALLOWED_SCENARIOS = new Set(['konbini', 'kuyakusho', 'school', 'interview', 'free']);

app.post('/api/coach/japanese', async (req: Request, res: Response) => {
  const ai = createAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI-сэнсэй сейчас отключён на сервере (GEMINI_API_KEY не задан). Все офлайн-тренажёры японского доступны.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const modeRaw = cleanStr(body.mode, 16);
  const mode: 'check' | 'roleplay' = modeRaw === 'roleplay' ? 'roleplay' : 'check';
  const levelRaw = cleanStr(body.level, 8);
  const level: 'N5' | 'N4' | 'N3' =
    levelRaw === 'N4' || levelRaw === 'N3' ? levelRaw : 'N5';
  const scenarioRaw = cleanStr(body.scenario, 24);
  const scenario = ALLOWED_SCENARIOS.has(scenarioRaw) ? scenarioRaw : 'free';
  const userMessage = cleanStr(body.userMessage, 1500);
  const historyRaw = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const historyLines = historyRaw
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const rec = item as Record<string, unknown>;
      const role = rec.role === 'sensei' ? 'Сэнсэй' : 'Ученик';
      const text = cleanStr(rec.text, 400);
      return text ? `${role}: ${text}` : '';
    })
    .filter(Boolean);

  if (!userMessage) {
    res.status(400).json({ error: 'Введите фразу на японском или опишите ситуацию.' });
    return;
  }

  const scenarioLabel: Record<string, string> = {
    konbini: 'Конбини (コンビニ: касса, подогрев бэнто, пакет, оплата)',
    kuyakusho: 'Мэрия (区役所: регистрация адреса 住民票, страховка 国民健康保険)',
    school: 'Языковая школа (日本語学校: расписание, виза, учёба с преподавателем)',
    interview: 'IT-собеседование в Японии (自己紹介, опыт .NET, мотивация)',
    free: 'Свободная практика (бытовая Япония)',
  };

  const contents = [
    `Режим: ${mode === 'roleplay' ? 'Ролевой диалог — ответь в роли собеседника в Японии и мягко поправь ошибки ученика' : 'Проверка фразы ученика — исправь естественность, частицы и вежливость'}`,
    `Целевой уровень JLPT: ${level}`,
    `Сценарий: ${scenarioLabel[scenario] ?? scenarioLabel.free}`,
    historyLines.length > 0 ? `Контекст диалога:\n${historyLines.join('\n')}` : '',
    `Реплика ученика:\n${userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction:
          'Ты опытный преподаватель японского языка для русскоязычного студента, готовящегося к переезду в Японию (уровни N5–N3). Отвечай строго в JSON. Подстраивай словарь и грамматику в replyJa под запрошенный уровень JLPT (используй вежливый стиль です/ます, если сценарий официальный). В furigana дай тот же японский ответ с чтениями в скобках, например 日本(にほん). В vocabToSave верни 1–3 полезных слова/выражения из ответа для добавления в FSRS-колоду.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replyJa: { type: Type.STRING, description: 'Ответ или исправленный вариант на естественном японском' },
            furigana: { type: Type.STRING, description: 'Тот же ответ с фуриганой в скобках для кандзи' },
            translationRu: { type: Type.STRING, description: 'Точный перевод replyJa на русский' },
            corrections: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Список замечаний и исправлений по фразе ученика на русском',
            },
            explanationRu: {
              type: Type.STRING,
              description: 'Короткое пояснение грамматики/вежливости на русском',
            },
            vocabToSave: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  front: { type: Type.STRING, description: 'Слово/фраза на японском с чтением' },
                  back: { type: Type.STRING, description: 'Перевод на русский и короткий контекст' },
                },
                required: ['front', 'back'],
              },
              description: '1–3 полезных слова/выражения в колоду',
            },
          },
          required: ['replyJa', 'furigana', 'translationRu', 'corrections', 'explanationRu', 'vocabToSave'],
        },
      },
    });

    const parsed = parseJsonResponse<{
      replyJa: string;
      furigana: string;
      translationRu: string;
      corrections: string[];
      explanationRu: string;
      vocabToSave: Array<{ front: string; back: string }>;
    }>(response.text);

    res.json({
      replyJa: cleanStr(parsed.replyJa, 600),
      furigana: cleanStr(parsed.furigana, 900),
      translationRu: cleanStr(parsed.translationRu, 600),
      corrections: Array.isArray(parsed.corrections)
        ? parsed.corrections.slice(0, 5).map((s) => cleanStr(s, 240)).filter(Boolean)
        : [],
      explanationRu: cleanStr(parsed.explanationRu, 600),
      vocabToSave: Array.isArray(parsed.vocabToSave)
        ? parsed.vocabToSave
            .slice(0, 3)
            .map((v) => ({
              front: cleanStr(v?.front, 120),
              back: cleanStr(v?.back, 160),
            }))
            .filter((v) => v.front && v.back)
        : [],
    });
  } catch (err) {
    console.error('[coach/japanese]', err);
    res.status(502).json({
      error: 'Не удалось получить ответ от AI-сэнсэя. Попробуйте позже.',
    });
  }
});

// ── 4. AI-разбор недельного аудита (только обезличенные числа) ───────────────
app.post('/api/coach/weekly', async (req: Request, res: Response) => {
  const ai = createAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI-аудит отключён на сервере (GEMINI_API_KEY не задан). Офлайн-аудит работает полностью локально.',
    });
    return;
  }

  const b = (req.body ?? {}) as Record<string, unknown>;
  const metrics = {
    daysToFlight: cleanNum(b.daysToFlight, 0, 5000, 700),
    coePct: cleanNum(b.coePct, 0, 100, 0),
    debtPaidPct: cleanNum(b.debtPaidPct, 0, 100, 0),
    jpWeekHours: cleanNum(b.jpWeekHours, 0, 100, 0),
    jpTargetWeekHours: cleanNum(b.jpTargetWeekHours, 0, 100, 7),
    jpTotalHours: cleanNum(b.jpTotalHours, 0, 3000, 0),
    dotnetReviewed7d: cleanNum(b.dotnetReviewed7d, 0, 1000, 0),
    openTechGaps: cleanNum(b.openTechGaps, 0, 500, 0),
    crmActive: cleanNum(b.crmActive, 0, 200, 0),
    crmStale: cleanNum(b.crmStale, 0, 200, 0),
    habitAvgPct7d: cleanNum(b.habitAvgPct7d, 0, 100, 0),
    focusMinutes7d: cleanNum(b.focusMinutes7d, 0, 10000, 0),
    docsReadyPct: cleanNum(b.docsReadyPct, 0, 100, 0),
    activeRisksCount: cleanNum(b.activeRisksCount, 0, 50, 0),
  };

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: `Обезличенная недельная сводка цели JP28 (вылет в Японию к 2028-10-01):\n${JSON.stringify(metrics, null, 2)}`,
      config: {
        systemInstruction:
          'Ты спокойный и прагматичный стратегический трекер цели JP28. На вход даны только обезличенные метрики за 7 дней. Дай трезвый диагноз без паники и мотивационной воды: определи главный риск недели, предложи ровно 3 конкретных измеримых действия на следующую неделю и при необходимости подскажи, нужен ли антикризисный режим. Отвечай строго по-русски в JSON.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            riskLevel: {
              type: Type.STRING,
              description: 'low, medium или high',
            },
            diagnosis: {
              type: Type.STRING,
              description: 'Честный диагноз траектории за 7 дней (2–3 предложения)',
            },
            nextWeekActions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 конкретных действия на следующую неделю',
            },
            protocolHint: {
              type: Type.STRING,
              description: 'Короткая рекомендация по режиму энергии или антикризисному протоколу (1 предложение)',
            },
          },
          required: ['riskLevel', 'diagnosis', 'nextWeekActions', 'protocolHint'],
        },
      },
    });

    const parsed = parseJsonResponse<{
      riskLevel: string;
      diagnosis: string;
      nextWeekActions: string[];
      protocolHint: string;
    }>(response.text);

    const riskLevel =
      parsed.riskLevel === 'high' || parsed.riskLevel === 'medium' || parsed.riskLevel === 'low'
        ? parsed.riskLevel
        : 'medium';

    res.json({
      riskLevel,
      diagnosis: cleanStr(parsed.diagnosis, 600),
      nextWeekActions: Array.isArray(parsed.nextWeekActions)
        ? parsed.nextWeekActions.slice(0, 3).map((s) => cleanStr(s, 180)).filter(Boolean)
        : [],
      protocolHint: cleanStr(parsed.protocolHint, 260),
    });
  } catch (err) {
    console.error('[coach/weekly]', err);
    res.status(502).json({
      error: 'Не удалось получить недельный AI-разбор. Попробуйте позже.',
    });
  }
});

// ── 5. Живой курс JPY → RUB (только фиксированные публичные источники, кэш 6ч)
interface FxCacheEntry {
  readonly rubPerJpy: number;
  readonly asOf: string;
  readonly source: string;
  readonly fetchedAt: number;
}

const FX_TTL_MS = 6 * 60 * 60 * 1000;
let fxCache: FxCacheEntry | null = null;

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveJpyRub(): Promise<FxCacheEntry> {
  // Источник 1: ЦБ РФ (дневной JSON-зеркало, стандартный фиксированный URL)
  try {
    const r = await fetchWithTimeout('https://www.cbr-xml-daily.ru/daily_json.js', 4500);
    if (r.ok) {
      const json = (await r.json()) as {
        Date?: string;
        Valute?: { JPY?: { Value?: number; Nominal?: number } };
      };
      const jpy = json.Valute?.JPY;
      if (jpy && typeof jpy.Value === 'number' && typeof jpy.Nominal === 'number' && jpy.Nominal > 0) {
        const rate = Number((jpy.Value / jpy.Nominal).toFixed(4));
        if (rate > 0.1 && rate < 5) {
          return {
            rubPerJpy: rate,
            asOf: typeof json.Date === 'string' ? json.Date.slice(0, 10) : new Date().toISOString().slice(0, 10),
            source: 'ЦБ РФ',
            fetchedAt: Date.now(),
          };
        }
      }
    }
  } catch {
    // Переходим к резервному источнику
  }

  // Источник 2: open.er-api.com (резервный публичный курс без ключей)
  const r2 = await fetchWithTimeout('https://open.er-api.com/v6/latest/JPY', 4500);
  if (r2.ok) {
    const json = (await r2.json()) as {
      time_last_update_utc?: string;
      rates?: { RUB?: number };
    };
    const rub = json.rates?.RUB;
    if (typeof rub === 'number' && rub > 0.1 && rub < 5) {
      return {
        rubPerJpy: Number(rub.toFixed(4)),
        asOf: new Date().toISOString().slice(0, 10),
        source: 'ExchangeRate API',
        fetchedAt: Date.now(),
      };
    }
  }

  throw new Error('Внешние источники курса JPY/RUB недоступны.');
}

app.get('/api/fx/jpy-rub', async (_req: Request, res: Response) => {
  const now = Date.now();
  if (fxCache && now - fxCache.fetchedAt < FX_TTL_MS) {
    res.json({
      rubPerJpy: fxCache.rubPerJpy,
      asOf: fxCache.asOf,
      source: fxCache.source,
      cached: true,
    });
    return;
  }

  try {
    const fresh = await fetchLiveJpyRub();
    fxCache = fresh;
    res.json({
      rubPerJpy: fresh.rubPerJpy,
      asOf: fresh.asOf,
      source: fresh.source,
      cached: false,
    });
  } catch (err) {
    console.error('[fx/jpy-rub]', err);
    if (fxCache) {
      res.json({
        rubPerJpy: fxCache.rubPerJpy,
        asOf: fxCache.asOf,
        source: `${fxCache.source} (кэш)`,
        cached: true,
      });
      return;
    }
    res.status(503).json({
      error: 'Не удалось обновить курс JPY/RUB (нет сети или источник недоступен). Можно задать курс вручную.',
    });
  }
});

// ── 6. Раздача SPA (Vite middlewares в dev, dist/ в prod) ───────────────────
async function start(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[jp-los] server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void start();
