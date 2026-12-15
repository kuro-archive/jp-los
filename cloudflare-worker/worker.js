// ══════════════════════════════════════════════════════════════════════════════
// 静 · LIFE OS (JP28) — CLOUDFLARE WORKER AI & FX PROXY
// • 0 зависимостей, 0 ₽ на бесплатном тарифе Cloudflare, НЕ засыпает никогда.
// • Каскад бесплатных AI-провайдеров (пробует по очереди, авто-переключение
//   при HTTP 429 / 404 / таймауте / сбое JSON):
//     1. Groq (бесплатно, 1-й приоритет) — Secret `GROQ_API_KEY` (по умолч. `openai/gpt-oss-120b`)
//     2. Gemini                          — Secret `GEMINI_API_KEY` (опц. `GEMINI_MODEL`)
//     3. OpenRouter (:free)              — Secret `OPENROUTER_API_KEY` (опц. `OPENROUTER_MODEL`)
//     4. Cloudflare Workers AI           — Binding `AI` (`@cf/openai/gpt-oss-120b`,
//                                          10 000 бесплатных нейронов/день без ключей)
// • Можно включить любую комбинацию (рекомендуем: `GROQ_API_KEY` + привязка `AI`).
// • `ALLOWED_ORIGINS` (Text, опц.) — домены через запятую
//   (по умолчанию уже разрешён https://kuro-archive.github.io).
// ══════════════════════════════════════════════════════════════════════════════

const MODEL = 'gemini-4-hydrogen';
const GEMINI_FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash-lite'];
const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';
const GROQ_FALLBACK_MODELS = ['qwen/qwen3-32b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
const OPENROUTER_DEFAULT_MODEL = 'openrouter/free';
const CF_AI_DEFAULT_MODEL = '@cf/openai/gpt-oss-120b';
const CF_AI_FALLBACK_MODELS = ['@cf/qwen/qwen3.8-27b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];

const MAX_BODY_BYTES = 65_536;
const DEFAULT_ALLOWED_ORIGINS = [
  'https://kuro-archive.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];
const ALLOWED_SCENARIOS = new Set(['konbini', 'kuyakusho', 'school', 'interview', 'free']);
const ALLOWED_SECTIONS = new Set(['', 'finance', 'dotnet', 'japanese', 'projects', 'study']);
const ALLOWED_MODES = new Set(['focus', 'jp', 'net']);

function cleanStr(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNum(value, min, max, fallback = 0) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function resolvePrimaryModel(env) {
  const custom = cleanStr(env?.GEMINI_MODEL, 80);
  return custom || MODEL;
}

function getConfiguredProviders(env) {
  const providers = [];
  if (String(env?.GROQ_API_KEY || '').trim()) providers.push('groq');
  if (String(env?.GEMINI_API_KEY || '').trim()) providers.push('gemini');
  if (String(env?.OPENROUTER_API_KEY || '').trim()) providers.push('openrouter');
  if (env?.AI && typeof env.AI.run === 'function') providers.push('cloudflare-ai');
  return providers;
}

function resolveActivePrimaryModel(env, providers) {
  const first = providers[0];
  if (first === 'groq') return cleanStr(env?.GROQ_MODEL, 80) || GROQ_DEFAULT_MODEL;
  if (first === 'gemini') return resolvePrimaryModel(env);
  if (first === 'openrouter') return cleanStr(env?.OPENROUTER_MODEL, 100) || OPENROUTER_DEFAULT_MODEL;
  if (first === 'cloudflare-ai') return cleanStr(env?.CF_AI_MODEL, 100) || CF_AI_DEFAULT_MODEL;
  return GROQ_DEFAULT_MODEL;
}

function buildAllowedOrigins(env) {
  const extra = String(env?.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
}

function securityHeaders(origin, isAllowedOrigin, cacheControl = 'no-store') {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': cacheControl,
  };
  if (origin && isAllowedOrigin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '3600';
  }
  return headers;
}

function jsonResponse(data, status, origin, isAllowedOrigin, cacheControl = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: securityHeaders(origin, isAllowedOrigin, cacheControl),
  });
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { error: 'Слишком большой запрос (лимит 64 КБ).', status: 413 };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { error: 'Слишком большой запрос (лимит 64 КБ).', status: 413 };
  }
  if (!text.trim()) return { body: {} };
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'Ожидался JSON-объект.', status: 400 };
    }
    return { body: parsed };
  } catch {
    return { error: 'Некорректный JSON в теле запроса.', status: 400 };
  }
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Преобразует Gemini-схему (OBJECT/STRING/INTEGER/ARRAY) в стандартный JSON Schema (draft-07)
function toStandardJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'object' };
  const typeMap = {
    OBJECT: 'object',
    ARRAY: 'array',
    STRING: 'string',
    INTEGER: 'integer',
    NUMBER: 'number',
    BOOLEAN: 'boolean',
  };
  const out = {};
  if (typeof schema.type === 'string') {
    out.type = typeMap[schema.type] || schema.type.toLowerCase();
  }
  if (schema.properties && typeof schema.properties === 'object') {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out.properties[k] = toStandardJsonSchema(v);
    }
  }
  if (schema.items && typeof schema.items === 'object') {
    out.items = toStandardJsonSchema(schema.items);
  }
  if (Array.isArray(schema.required)) {
    out.required = [...schema.required];
  }
  return out;
}

function buildJsonContractHint(responseSchema) {
  const std = toStandardJsonSchema(responseSchema);
  return `Верни строго один валидный JSON-объект без пояснений и без markdown-обёртки. Схема JSON: ${JSON.stringify(std)}`;
}

function parseModelJson(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Пустой ответ модели');
  }
  // Убираем возможные блоки <think>...</think> у reasoning-моделей и markdown-ограждения
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const direct = JSON.parse(stripped);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch {
    // Попробуем аккуратно вырезать первый JSON-объект { ... }
  }
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const sliced = stripped.slice(start, end + 1);
    const parsed = JSON.parse(sliced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }
  throw new Error('Модель вернула невалидный JSON');
}

// ── Провайдер 1: Google Gemini API ──────────────────────────────────────────

function extractGeminiAnswerText(data) {
  const parts = Array.isArray(data?.candidates?.[0]?.content?.parts)
    ? data.candidates[0].content.parts
    : [];
  const answerPart =
    parts.find((p) => p && !p.thought && typeof p.text === 'string' && p.text.trim()) ||
    parts.find((p) => p && typeof p.text === 'string' && p.text.trim());
  return typeof answerPart?.text === 'string' ? answerPart.text : '';
}

async function callGeminiOnce(apiKey, modelName, payload) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
  let res;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      },
      24_000,
    );
  } catch (err) {
    if (err && typeof err === 'object' && err.name === 'AbortError') {
      throw new Error(`Превышено время ожидания ответа от Gemini (${modelName}, 24 с)`);
    }
    throw err;
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = await res.json();
      detail = cleanStr(errJson?.error?.message, 320);
    } catch {
      /* ignore non-JSON error body */
    }
    const err = new Error(
      detail ? `Gemini HTTP ${res.status} (${modelName}): ${detail}` : `Gemini HTTP ${res.status} (${modelName})`,
    );
    err.httpStatus = res.status;
    throw err;
  }

  const data = await res.json();
  const rawText = extractGeminiAnswerText(data);
  if (!rawText.trim()) {
    const reason = cleanStr(data?.candidates?.[0]?.finishReason, 40);
    throw new Error(reason ? `Пустой ответ от Gemini (${modelName}, ${reason})` : `Пустой ответ от Gemini (${modelName})`);
  }
  return parseModelJson(rawText);
}

async function tryGemini(env, { systemInstruction, contents, responseSchema }) {
  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  const primary = resolvePrimaryModel(env);
  const modelsToTry = [primary, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== primary)];
  const payload = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: contents }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema,
    },
  };

  let lastErr;
  for (let i = 0; i < modelsToTry.length; i += 1) {
    const modelName = modelsToTry[i];
    try {
      const data = await callGeminiOnce(apiKey, modelName, payload);
      return { data, model: modelName };
    } catch (err) {
      lastErr = err;
      const status = err && typeof err === 'object' ? err.httpStatus : undefined;
      if ((status === 404 || status === 429) && i < modelsToTry.length - 1) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

// ── Провайдеры 1 и 3: OpenAI-совместимые (Groq / OpenRouter) ────────────────

function isGptOssModel(modelName) {
  return String(modelName || '').toLowerCase().includes('gpt-oss');
}

function isReasoningModel(modelName) {
  const low = String(modelName || '').toLowerCase();
  return low.includes('gpt-oss') || low.includes('qwen3');
}

async function callOpenAiCompatOnce({
  endpoint,
  providerLabel,
  apiKey,
  modelName,
  extraHeaders,
  systemPrompt,
  contents,
  useJsonObject,
  isGroq = false,
}) {
  const reasoning = isReasoningModel(modelName);
  const body = {
    model: modelName,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: contents },
    ],
    temperature: 0.4,
  };
  if (isGroq && reasoning) {
    body.max_completion_tokens = 2400;
    if (isGptOssModel(modelName)) {
      body.reasoning_effort = 'medium';
    }
  } else {
    body.max_tokens = reasoning ? 2400 : 1800;
  }
  if (useJsonObject) {
    body.response_format = { type: 'json_object' };
  }

  let res;
  try {
    res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(extraHeaders || {}),
        },
        body: JSON.stringify(body),
      },
      26_000,
    );
  } catch (err) {
    if (err && typeof err === 'object' && err.name === 'AbortError') {
      throw new Error(`Превышено время ожидания ${providerLabel} (${modelName}, 26 с)`);
    }
    throw err;
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = await res.json();
      detail = cleanStr(errJson?.error?.message || errJson?.message, 260);
    } catch {
      /* ignore */
    }
    const err = new Error(
      detail ? `${providerLabel} HTTP ${res.status} (${modelName}): ${detail}` : `${providerLabel} HTTP ${res.status} (${modelName})`,
    );
    err.httpStatus = res.status;
    throw err;
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  return parseModelJson(content);
}

async function tryGroq(env, { systemInstruction, contents, responseSchema }) {
  const apiKey = String(env?.GROQ_API_KEY || '').trim();
  const primary = cleanStr(env?.GROQ_MODEL, 80) || GROQ_DEFAULT_MODEL;
  const modelsToTry = [primary, ...GROQ_FALLBACK_MODELS.filter((m) => m !== primary)];
  const systemPrompt = `${systemInstruction}\n\n${buildJsonContractHint(responseSchema)}`;

  let lastErr;
  for (let i = 0; i < modelsToTry.length; i += 1) {
    const modelName = modelsToTry[i];
    try {
      try {
        const data = await callOpenAiCompatOnce({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          providerLabel: 'Groq',
          apiKey,
          modelName,
          systemPrompt,
          contents,
          useJsonObject: true,
          isGroq: true,
        });
        return { data, model: modelName };
      } catch (firstErr) {
        const firstStatus = firstErr && typeof firstErr === 'object' ? firstErr.httpStatus : undefined;
        // Если модель отклонила response_format=json_object (HTTP 400), пробуем ту же модель без него
        if (firstStatus === 400) {
          const data = await callOpenAiCompatOnce({
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            providerLabel: 'Groq',
            apiKey,
            modelName,
            systemPrompt,
            contents,
            useJsonObject: false,
            isGroq: true,
          });
          return { data, model: modelName };
        }
        throw firstErr;
      }
    } catch (err) {
      lastErr = err;
      const status = err && typeof err === 'object' ? err.httpStatus : undefined;
      const shouldRetryNext =
        status === 404 || status === 429 || status === 500 || status === 503 || status === undefined;
      if (shouldRetryNext && i < modelsToTry.length - 1) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function tryOpenRouter(env, { systemInstruction, contents, responseSchema }) {
  const apiKey = String(env?.OPENROUTER_API_KEY || '').trim();
  const modelName = cleanStr(env?.OPENROUTER_MODEL, 100) || OPENROUTER_DEFAULT_MODEL;
  const systemPrompt = `${systemInstruction}\n\n${buildJsonContractHint(responseSchema)}`;
  const data = await callOpenAiCompatOnce({
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    providerLabel: 'OpenRouter',
    apiKey,
    modelName,
    extraHeaders: {
      'HTTP-Referer': 'https://kuro-archive.github.io',
      'X-Title': 'JP28 Life OS',
    },
    systemPrompt,
    contents,
    useJsonObject: false,
  });
  return { data, model: modelName };
}

// ── Провайдер 4: Встроенный Cloudflare Workers AI (Binding `AI`) ────────────

function extractCfAiPayload(res) {
  if (!res || typeof res !== 'object') return res;
  if (res.response !== undefined && res.response !== null) return res.response;
  const choiceContent = res?.choices?.[0]?.message?.content;
  if (choiceContent !== undefined && choiceContent !== null) return choiceContent;
  // Поддержка OpenAI Responses-формата (напр. @cf/openai/gpt-oss-120b)
  if (Array.isArray(res.output)) {
    for (let i = res.output.length - 1; i >= 0; i -= 1) {
      const item = res.output[i];
      if (!item || typeof item !== 'object') continue;
      if (typeof item.text === 'string' && item.text.trim()) return item.text;
      if (Array.isArray(item.content)) {
        const textPart = item.content.find(
          (p) => p && typeof p === 'object' && typeof p.text === 'string' && p.text.trim(),
        );
        if (textPart) return textPart.text;
      }
    }
  }
  if (typeof res.output_text === 'string' && res.output_text.trim()) return res.output_text;
  return res;
}

async function tryCloudflareAi(env, { systemInstruction, contents, responseSchema }) {
  const aiBinding = env?.AI;
  if (!aiBinding || typeof aiBinding.run !== 'function') {
    throw new Error('Привязка Cloudflare AI не подключена');
  }
  const primary = cleanStr(env?.CF_AI_MODEL, 100) || CF_AI_DEFAULT_MODEL;
  const modelsToTry = [primary, ...CF_AI_FALLBACK_MODELS.filter((m) => m !== primary)];
  const stdSchema = toStandardJsonSchema(responseSchema);
  const systemPrompt = `${systemInstruction}\n\n${buildJsonContractHint(responseSchema)}`;

  let lastErr;
  for (let i = 0; i < modelsToTry.length; i += 1) {
    const modelName = modelsToTry[i];
    const maxTokens = isReasoningModel(modelName) ? 2200 : 1800;
    try {
      // Сначала пробуем строгий json_schema, при ошибке валидации схемы — мягкий JSON-режим
      try {
        const res = await aiBinding.run(modelName, {
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: contents },
          ],
          max_tokens: maxTokens,
          response_format: {
            type: 'json_schema',
            json_schema: stdSchema,
          },
        });
        return { data: parseModelJson(extractCfAiPayload(res)), model: modelName };
      } catch (schemaErr) {
        const res = await aiBinding.run(modelName, {
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: contents },
          ],
          max_tokens: maxTokens,
        });
        if (!res) throw schemaErr;
        return { data: parseModelJson(extractCfAiPayload(res)), model: modelName };
      }
    } catch (err) {
      const msg = err instanceof Error ? cleanStr(err.message, 220) : 'сбой ответа';
      lastErr = new Error(`Cloudflare AI (${modelName}): ${msg}`);
    }
  }
  throw lastErr;
}

// ── Единый каскад провайдеров: Groq → Gemini → OpenRouter → Cloudflare AI ───

async function callAiJson(env, req) {
  const providers = getConfiguredProviders(env);
  if (providers.length === 0) {
    throw new Error('На сервере не настроен ни один AI-провайдер.');
  }

  const runners = {
    groq: () => tryGroq(env, req),
    gemini: () => tryGemini(env, req),
    openrouter: () => tryOpenRouter(env, req),
    'cloudflare-ai': () => tryCloudflareAi(env, req),
  };

  const errors = [];
  for (const name of providers) {
    try {
      const { data, model } = await runners[name]();
      return { data, provider: name, model };
    } catch (err) {
      const msg = err instanceof Error ? cleanStr(err.message, 260) : String(err);
      errors.push(msg);
    }
  }

  if (errors.length === 1) {
    throw new Error(errors[0]);
  }
  throw new Error(errors.join(' | '));
}

// ── Обработчики маршрутов AI-коуча ──────────────────────────────────────────

async function handleDotnet(body, env) {
  const modeRaw = cleanStr(body.mode, 16);
  const mode = modeRaw === 'cr' || modeRaw === 'why' || modeRaw === 'card' ? modeRaw : 'card';
  const promptText = cleanStr(body.prompt, 3000);
  const reference = cleanStr(body.reference, 3000);
  const userAnswer = cleanStr(body.userAnswer, 4000);
  const topic = cleanStr(body.topic, 160);

  if (!promptText || !userAnswer) {
    return { status: 400, data: { error: 'Нужны вопрос/код и ваш ответ для проверки.' } };
  }

  const modeHint =
    mode === 'cr'
      ? 'Это раунд Live Code Review на Middle/Senior .NET собеседовании. Оцени, нашёл ли кандидат критические баги и предложил ли корректный фикс.'
      : mode === 'why'
        ? 'Это раунд «Три почему» на .NET собеседовании. Оцени глубину понимания CLR, EF Core, ASP.NET Core, PostgreSQL и компромиссов.'
        : 'Это ответ по карточке .NET/C#. Проверь точность, полноту и укажи, на чём кандидат может посыпаться при уточнениях.';

  const contents = [
    `Режим: ${modeHint}`,
    topic ? `Тема: ${topic}` : '',
    `Задание / вопрос:\n${promptText}`,
    reference ? `Эталонный конспект:\n${reference}` : '',
    `Ответ кандидата:\n${userAnswer}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data: parsed, provider, model } = await callAiJson(env, {
    systemInstruction:
      'Ты строгий, но доброжелательный Senior/Staff .NET Team Lead. Отвечай строго по-русски в JSON, без воды. Оценивай 0–10. В suggestedGaps верни 0–3 коротких пробела для FSRS.',
    contents,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        score: { type: 'INTEGER' },
        verdict: { type: 'STRING' },
        strengths: { type: 'ARRAY', items: { type: 'STRING' } },
        missed: { type: 'ARRAY', items: { type: 'STRING' } },
        followUpQuestion: { type: 'STRING' },
        suggestedGaps: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['score', 'verdict', 'strengths', 'missed', 'followUpQuestion', 'suggestedGaps'],
    },
  });

  return {
    status: 200,
    data: {
      score: cleanNum(parsed.score, 0, 10, 5),
      verdict: cleanStr(parsed.verdict, 500),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.slice(0, 4).map((s) => cleanStr(s, 240)) : [],
      missed: Array.isArray(parsed.missed) ? parsed.missed.slice(0, 5).map((s) => cleanStr(s, 260)) : [],
      followUpQuestion: cleanStr(parsed.followUpQuestion, 320),
      suggestedGaps: Array.isArray(parsed.suggestedGaps)
        ? parsed.suggestedGaps.slice(0, 3).map((s) => cleanStr(s, 110)).filter(Boolean)
        : [],
      provider,
      model,
    },
  };
}

async function handleJapanese(body, env) {
  const mode = cleanStr(body.mode, 16) === 'roleplay' ? 'roleplay' : 'check';
  const levelRaw = cleanStr(body.level, 8);
  const level = levelRaw === 'N4' || levelRaw === 'N3' ? levelRaw : 'N5';
  const scenarioRaw = cleanStr(body.scenario, 24);
  const scenario = ALLOWED_SCENARIOS.has(scenarioRaw) ? scenarioRaw : 'free';
  const userMessage = cleanStr(body.userMessage, 1500);
  const historyLines = (Array.isArray(body.history) ? body.history.slice(-6) : [])
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const role = item.role === 'sensei' ? 'Сэнсэй' : 'Ученик';
      const text = cleanStr(item.text, 400);
      return text ? `${role}: ${text}` : '';
    })
    .filter(Boolean);

  if (!userMessage) {
    return { status: 400, data: { error: 'Введите фразу на японском или опишите ситуацию.' } };
  }

  const scenarioLabel = {
    konbini: 'Конбини (コンビニ: касса, подогрев бэнто, пакет, оплата)',
    kuyakusho: 'Мэрия (区役所: регистрация адреса 住民票, страховка)',
    school: 'Языковая школа (日本語学校: расписание, виза, учёба)',
    interview: 'IT-собеседование в Японии (自己紹介, опыт .NET, мотивация)',
    free: 'Свободная практика (бытовая Япония)',
  };

  const contents = [
    `Режим: ${mode === 'roleplay' ? 'Ролевой диалог — ответь в роли и мягко поправь ошибки' : 'Проверка фразы — исправь естественность, частицы и вежливость'}`,
    `Уровень JLPT: ${level}`,
    `Сценарий: ${scenarioLabel[scenario] || scenarioLabel.free}`,
    historyLines.length > 0 ? `Контекст:\n${historyLines.join('\n')}` : '',
    `Реплика ученика:\n${userMessage}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data: parsed, provider, model } = await callAiJson(env, {
    systemInstruction:
      'Ты преподаватель японского языка (N5–N3) для студента, готовящегося к переезду в Японию. Отвечай строго в JSON. В furigana дай ответ с чтениями в скобках, например 日本(にほん). В vocabToSave верни 1–3 слова в колоду.',
    contents,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        replyJa: { type: 'STRING' },
        furigana: { type: 'STRING' },
        translationRu: { type: 'STRING' },
        corrections: { type: 'ARRAY', items: { type: 'STRING' } },
        explanationRu: { type: 'STRING' },
        vocabToSave: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              front: { type: 'STRING' },
              back: { type: 'STRING' },
            },
            required: ['front', 'back'],
          },
        },
      },
      required: ['replyJa', 'furigana', 'translationRu', 'corrections', 'explanationRu', 'vocabToSave'],
    },
  });

  return {
    status: 200,
    data: {
      replyJa: cleanStr(parsed.replyJa, 600),
      furigana: cleanStr(parsed.furigana, 900),
      translationRu: cleanStr(parsed.translationRu, 600),
      corrections: Array.isArray(parsed.corrections)
        ? parsed.corrections.slice(0, 5).map((s) => cleanStr(s, 260)).filter(Boolean)
        : [],
      explanationRu: cleanStr(parsed.explanationRu, 800),
      vocabToSave: Array.isArray(parsed.vocabToSave)
        ? parsed.vocabToSave
            .slice(0, 3)
            .map((v) => ({ front: cleanStr(v?.front, 120), back: cleanStr(v?.back, 160) }))
            .filter((v) => v.front && v.back)
        : [],
      provider,
      model,
    },
  };
}

async function handleWeekly(body, env) {
  const metrics = {
    daysToFlight: cleanNum(body.daysToFlight, 0, 5000, 700),
    coePct: cleanNum(body.coePct, 0, 100, 0),
    debtPaidPct: cleanNum(body.debtPaidPct, 0, 100, 0),
    jpWeekHours: cleanNum(body.jpWeekHours, 0, 100, 0),
    jpTargetWeekHours: cleanNum(body.jpTargetWeekHours, 0, 100, 7),
    jpTotalHours: cleanNum(body.jpTotalHours, 0, 3000, 0),
    dotnetReviewed7d: cleanNum(body.dotnetReviewed7d, 0, 1000, 0),
    openTechGaps: cleanNum(body.openTechGaps, 0, 500, 0),
    crmActive: cleanNum(body.crmActive, 0, 200, 0),
    crmStale: cleanNum(body.crmStale, 0, 200, 0),
    habitAvgPct7d: cleanNum(body.habitAvgPct7d, 0, 100, 0),
    focusMinutes7d: cleanNum(body.focusMinutes7d, 0, 10000, 0),
    docsReadyPct: cleanNum(body.docsReadyPct, 0, 100, 0),
    activeRisksCount: cleanNum(body.activeRisksCount, 0, 50, 0),
  };

  const { data: parsed, provider, model } = await callAiJson(env, {
    systemInstruction:
      'Ты спокойный и прагматичный стратегический трекер цели JP28. На вход даны только обезличенные метрики за 7 дней. Дай трезвый диагноз без воды, определи главный риск недели и предложи ровно 3 конкретных действия. Отвечай строго по-русски в JSON.',
    contents: `Обезличенная недельная сводка JP28 (к 2028-10-01):\n${JSON.stringify(metrics, null, 2)}`,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        riskLevel: { type: 'STRING' },
        diagnosis: { type: 'STRING' },
        nextWeekActions: { type: 'ARRAY', items: { type: 'STRING' } },
        protocolHint: { type: 'STRING' },
      },
      required: ['riskLevel', 'diagnosis', 'nextWeekActions', 'protocolHint'],
    },
  });

  const riskLevel =
    parsed.riskLevel === 'high' || parsed.riskLevel === 'medium' || parsed.riskLevel === 'low'
      ? parsed.riskLevel
      : 'medium';

  return {
    status: 200,
    data: {
      riskLevel,
      diagnosis: cleanStr(parsed.diagnosis, 800),
      nextWeekActions: Array.isArray(parsed.nextWeekActions)
        ? parsed.nextWeekActions.slice(0, 3).map((s) => cleanStr(s, 200)).filter(Boolean)
        : [],
      protocolHint: cleanStr(parsed.protocolHint, 300),
      provider,
      model,
    },
  };
}

async function handleMentor(body, env) {
  const toneRaw = cleanStr(body.tone, 16);
  const tone = toneRaw === 'tough' || toneRaw === 'crisis' ? toneRaw : 'calm';
  const question = cleanStr(body.question, 1200) || 'Дай конкретный пинок и план на сегодня по моим цифрам.';
  const ctxRaw = body.context && typeof body.context === 'object' ? body.context : {};

  const safeRisks = Array.isArray(ctxRaw.topRisks)
    ? ctxRaw.topRisks.slice(0, 5).map((r) => ({
        severity: cleanStr(r?.severity, 16),
        area: cleanStr(r?.area, 40),
        title: cleanStr(r?.title, 140),
      }))
    : [];

  const safeContext = {
    today: cleanStr(ctxRaw.today, 16),
    dayMode: cleanStr(ctxRaw.dayMode, 16),
    daysToFlight: cleanNum(ctxRaw.daysToFlight, 0, 5000, 700),
    coePct: cleanNum(ctxRaw.coePct, 0, 100, 0),
    coeJpy: cleanNum(ctxRaw.coeJpy, 0, 50_000_000, 0),
    debtPaidPct: cleanNum(ctxRaw.debtPaidPct, 0, 100, 0),
    debtLeftRub: cleanNum(ctxRaw.debtLeftRub, 0, 50_000_000, 0),
    nextDebtDue: cleanStr(ctxRaw.nextDebtDue, 16) || null,
    nextDebtDays: typeof ctxRaw.nextDebtDays === 'number' ? cleanNum(ctxRaw.nextDebtDays, -365, 3650, 0) : null,
    jpTodayMin: cleanNum(ctxRaw.jpTodayMin, 0, 1440, 0),
    jpWeekHours: cleanNum(ctxRaw.jpWeekHours, 0, 168, 0),
    jpTargetWeekHours: cleanNum(ctxRaw.jpTargetWeekHours, 0, 168, 7),
    jpTotalHours: cleanNum(ctxRaw.jpTotalHours, 0, 5000, 0),
    jpLessonsDone: cleanNum(ctxRaw.jpLessonsDone, 0, 100, 0),
    jpLessonsTotal: cleanNum(ctxRaw.jpLessonsTotal, 1, 100, 24),
    jpDueCards: cleanNum(ctxRaw.jpDueCards, 0, 5000, 0),
    dotnetDueCards: cleanNum(ctxRaw.dotnetDueCards, 0, 5000, 0),
    leechCards: cleanNum(ctxRaw.leechCards, 0, 500, 0),
    openTechGaps: cleanNum(ctxRaw.openTechGaps, 0, 500, 0),
    dotnetBlocksDone: cleanNum(ctxRaw.dotnetBlocksDone, 0, 50, 0),
    crmActive: cleanNum(ctxRaw.crmActive, 0, 500, 0),
    crmStale: cleanNum(ctxRaw.crmStale, 0, 500, 0),
    careerDone: cleanNum(ctxRaw.careerDone, 0, 50, 0),
    studyOverdueCount: cleanNum(ctxRaw.studyOverdueCount, 0, 100, 0),
    nextStudyDue: cleanStr(ctxRaw.nextStudyDue, 16) || null,
    lastJlptPct: typeof ctxRaw.lastJlptPct === 'number' ? cleanNum(ctxRaw.lastJlptPct, 0, 100, 0) : null,
    lastItpecPct: typeof ctxRaw.lastItpecPct === 'number' ? cleanNum(ctxRaw.lastItpecPct, 0, 100, 0) : null,
    habitAvgPct7d: cleanNum(ctxRaw.habitAvgPct7d, 0, 100, 0),
    habitDoneToday: cleanNum(ctxRaw.habitDoneToday, 0, 50, 0),
    habitTotal: cleanNum(ctxRaw.habitTotal, 1, 50, 5),
    focusMinutes7d: cleanNum(ctxRaw.focusMinutes7d, 0, 10000, 0),
    docsReady: cleanNum(ctxRaw.docsReady, 0, 100, 0),
    docsTotal: cleanNum(ctxRaw.docsTotal, 0, 100, 18),
    openTasksCount: cleanNum(ctxRaw.openTasksCount, 0, 500, 0),
    topRisks: safeRisks,
  };

  // Расширенная память: последние 12 сообщений (6 пар) + до 24 долговременных фактов
  const historyLines = (Array.isArray(body.history) ? body.history.slice(-12) : [])
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const role = item.role === 'mentor' ? 'Наставник' : 'Пользователь';
      const text = cleanStr(item.text, 500);
      return text ? `${role}: ${text}` : '';
    })
    .filter(Boolean);

  const memoryLines = (Array.isArray(body.memories) ? body.memories.slice(0, 24) : [])
    .map((m) => (typeof m === 'string' ? cleanStr(m, 160) : ''))
    .filter(Boolean);

  const toneDirective =
    tone === 'tough'
      ? 'Тон: «Жёсткий пинок» — говори прямо, вскрывай прокрастинацию и разрыв с целью 2028-10-01, но зажигай боевой драйв и спортивный азарт: верь в пользователя и покажи, почему он реально вытянет эту планку.'
      : tone === 'crisis'
        ? 'Тон: «Антикризис» — пользователь устал или выжат. Сними чувство вины, по-человечески поддержи, напомни о уже сделанном и сузь план до 1–2 лёгких шагов по 10–15 минут, чтобы сохранить цепочку и вернуть вкус победы.'
        : 'Тон: «Спокойный стратег» — трезвый, тёплый и вдохновляющий наставник: опирается на реальные цифры, подсвечивает прогресс и заряжает уверенностью в пути к Японии.';

  const contents = [
    toneDirective,
    `Актуальный срез JP28 (вылет к 2028-10-01):\n${JSON.stringify(safeContext, null, 2)}`,
    memoryLines.length > 0 ? `Долговременная память о пользователе (факты и договорённости):\n- ${memoryLines.join('\n- ')}` : '',
    historyLines.length > 0 ? `Недавняя беседа:\n${historyLines.join('\n')}` : '',
    `Запрос пользователя:\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data: parsed, provider, model } = await callAiJson(env, {
    systemInstruction: [
      'Ты опытный персональный наставник, стратег и главный болельщик маршрута JP28 (релокация в Японию к 01.10.2028: закрытие долга, Middle .NET оффер, японский 0→N3 950ч, СПО/ITPEC FE, документы CoE ¥2M).',
      'Правила сильного ответа:',
      '1) Сначала прямо и по существу ответь на конкретный вопрос пользователя, опираясь на его реальные цифры из среза и факты из долговременной памяти/недавней беседы.',
      '2) В realityCheck дай содержательный, живой разбор на 4–7 предложений: отметь реальные плюсы/прогресс, покажи узкое горлышко и причинно-следственную связь (что сегодня сильнее всего приблизит вылет 01.10.2028), и обязательно дай честную, человеческую мотивацию — заземлённую на его факты и цель Японии, без пустых шаблонных цитат.',
      '3) Не повторяй дословно то, что уже обсуждалось в истории. Говори как живой старший товарищ, которому не всё равно.',
      '4) В warning укажи один конкретный риск с цифрой или дедлайном (либо пустую строку, если острых рисков нет).',
      '5) В actions верни 1–3 измеримых шага на сегодня (section: "", "finance", "dotnet", "japanese", "projects", "study"; timerMode: "focus" | "jp" | "net").',
      '6) В followUp дай короткий заряжающий финал — вдохновляющее напутствие или точный вопрос на старт прямо сейчас. В memoryToSave верни 0–2 новых коротких долговечных факта/договорённости (график смен, ограничения, приоритет, решение), которых ещё нет в памяти, либо [].',
      'Отвечай строго по-русски в JSON.',
    ].join('\n'),
    contents,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        headline: { type: 'STRING' },
        realityCheck: { type: 'STRING' },
        warning: { type: 'STRING' },
        actions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              durationMin: { type: 'INTEGER' },
              timerMode: { type: 'STRING' },
              section: { type: 'STRING' },
            },
            required: ['title', 'durationMin', 'timerMode', 'section'],
          },
        },
        followUp: { type: 'STRING' },
        memoryToSave: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['headline', 'realityCheck', 'warning', 'actions', 'followUp', 'memoryToSave'],
    },
  });

  return {
    status: 200,
    data: {
      headline: cleanStr(parsed.headline, 160),
      realityCheck: cleanStr(parsed.realityCheck, 1400),
      warning: cleanStr(parsed.warning, 320),
      actions: Array.isArray(parsed.actions)
        ? parsed.actions
            .slice(0, 3)
            .map((a) => ({
              title: cleanStr(a?.title, 160),
              durationMin: cleanNum(a?.durationMin, 5, 90, 20),
              timerMode: ALLOWED_MODES.has(cleanStr(a?.timerMode, 8)) ? cleanStr(a?.timerMode, 8) : 'focus',
              section: ALLOWED_SECTIONS.has(cleanStr(a?.section, 16)) ? cleanStr(a?.section, 16) : '',
            }))
            .filter((a) => a.title.length > 0)
        : [],
      followUp: cleanStr(parsed.followUp, 300),
      memoryToSave: Array.isArray(parsed.memoryToSave)
        ? parsed.memoryToSave
            .slice(0, 2)
            .map((s) => cleanStr(s, 160))
            .filter((s) => s.length >= 6)
        : [],
      provider,
      model,
    },
  };
}

async function fetchLiveJpyRub() {
  // Источник 1: ЦБ РФ (фиксированный публичный URL)
  try {
    const r = await fetchWithTimeout(
      'https://www.cbr-xml-daily.ru/daily_json.js',
      { headers: { Accept: 'application/json' }, cf: { cacheTtl: 21600, cacheEverything: true } },
      4500,
    );
    if (r.ok) {
      const json = await r.json();
      const jpy = json?.Valute?.JPY;
      if (jpy && typeof jpy.Value === 'number' && typeof jpy.Nominal === 'number' && jpy.Nominal > 0) {
        const rate = Number((jpy.Value / jpy.Nominal).toFixed(4));
        if (rate > 0.1 && rate < 5) {
          return {
            rubPerJpy: rate,
            asOf: typeof json.Date === 'string' ? json.Date.slice(0, 10) : new Date().toISOString().slice(0, 10),
            source: 'ЦБ РФ',
            cached: false,
          };
        }
      }
    }
  } catch {
    // Переходим к резервному источнику
  }

  // Источник 2: open.er-api.com (фиксированный резервный URL)
  const r2 = await fetchWithTimeout(
    'https://open.er-api.com/v6/latest/JPY',
    { headers: { Accept: 'application/json' }, cf: { cacheTtl: 21600, cacheEverything: true } },
    4500,
  );
  if (r2.ok) {
    const json = await r2.json();
    const rub = json?.rates?.RUB;
    if (typeof rub === 'number' && rub > 0.1 && rub < 5) {
      return {
        rubPerJpy: Number(rub.toFixed(4)),
        asOf: new Date().toISOString().slice(0, 10),
        source: 'ExchangeRate API',
        cached: false,
      };
    }
  }

  throw new Error('FX sources unavailable');
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = buildAllowedOrigins(env);
    const isAllowedOrigin = Boolean(origin && allowedOrigins.has(origin));

    // Отсекаем посторонние домены
    if (origin && !isAllowedOrigin) {
      return jsonResponse({ error: 'Домен не входит в список разрешённых (ALLOWED_ORIGINS).' }, 403, '', false);
    }

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, {
        status: 204,
        headers: securityHeaders(origin, isAllowedOrigin),
      });
    }

    const providers = getConfiguredProviders(env);
    const primaryModel = resolveActivePrimaryModel(env, providers);

    // 1. Статус AI-прокси
    if (request.method === 'GET' && url.pathname === '/api/coach/status') {
      return jsonResponse(
        {
          available: providers.length > 0,
          model: primaryModel,
          providers,
        },
        200,
        origin,
        isAllowedOrigin,
      );
    }

    // 2. Живой курс JPY/RUB
    if (request.method === 'GET' && url.pathname === '/api/fx/jpy-rub') {
      try {
        const fx = await fetchLiveJpyRub();
        return jsonResponse(fx, 200, origin, isAllowedOrigin, 'public, max-age=3600');
      } catch {
        return jsonResponse(
          { error: 'Не удалось обновить курс JPY/RUB. Можно задать курс вручную.' },
          503,
          origin,
          isAllowedOrigin,
        );
      }
    }

    // 3. POST-маршруты AI-тренера и Наставника
    if (request.method === 'POST' && url.pathname.startsWith('/api/coach/')) {
      if (!origin && String(env?.ALLOW_NO_ORIGIN || '') !== 'true') {
        return jsonResponse(
          { error: 'Прямые POST-запросы без разрешённого Origin запрещены.' },
          403,
          '',
          false,
        );
      }

      if (providers.length === 0) {
        return jsonResponse(
          { error: 'Не подключён ни один AI-провайдер (добавьте привязку AI или секрет GEMINI_API_KEY / GROQ_API_KEY).' },
          503,
          origin,
          isAllowedOrigin,
        );
      }

      const parsedBody = await readJsonBody(request);
      if (parsedBody.error) {
        return jsonResponse({ error: parsedBody.error }, parsedBody.status, origin, isAllowedOrigin);
      }

      try {
        let result;
        switch (url.pathname) {
          case '/api/coach/dotnet':
            result = await handleDotnet(parsedBody.body, env);
            break;
          case '/api/coach/japanese':
            result = await handleJapanese(parsedBody.body, env);
            break;
          case '/api/coach/weekly':
            result = await handleWeekly(parsedBody.body, env);
            break;
          case '/api/coach/mentor':
            result = await handleMentor(parsedBody.body, env);
            break;
          default:
            return jsonResponse({ error: 'Маршрут не найден.' }, 404, origin, isAllowedOrigin);
        }
        return jsonResponse(result.data, result.status, origin, isAllowedOrigin);
      } catch (err) {
        const msg = err instanceof Error ? cleanStr(err.message, 420) : '';
        return jsonResponse(
          {
            error: msg
              ? `Ошибка AI: ${msg}`
              : 'Не удалось получить ответ от AI. Попробуйте чуть позже.',
          },
          502,
          origin,
          isAllowedOrigin,
        );
      }
    }

    return jsonResponse(
      { ok: true, service: 'jp-los-ai-proxy', model: primaryModel, providers },
      200,
      origin,
      isAllowedOrigin,
    );
  },
};
