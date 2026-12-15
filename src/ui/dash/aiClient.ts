// ══════════════════════════════════════════════════════════════════════════════
// ГИБРИДНЫЙ КЛИЕНТ AI-ТРЕНЕРА И ЖИВОГО КУРСА JPY/RUB
// • Поддерживает как локальный сервер, так и опциональный удалённый AI-прокси
//   (для работы живого Gemini AI даже при хостинге фронта на GitHub Pages —
//   без хранения API-ключей в браузере!).
// • При отсутствии сервера тихо и без красных ошибок отдаёт флаг offline,
//   чтобы UI бесшовно использовал встроенный офлайн-тренер.
// ══════════════════════════════════════════════════════════════════════════════

import type {
  MentorCoachRequest,
  MentorCoachResponse,
} from './mentorContext';

export type {
  MentorActionItem,
  MentorCoachRequest,
  MentorCoachResponse,
  MentorContextDigest,
  MentorHistoryItem,
  MentorTone,
} from './mentorContext';

export interface DotnetCoachRequest {
  readonly mode: 'cr' | 'why' | 'card';
  readonly topic?: string;
  readonly prompt: string;
  readonly reference?: string;
  readonly userAnswer: string;
}

export interface DotnetCoachResponse {
  readonly score: number;
  readonly verdict: string;
  readonly strengths: readonly string[];
  readonly missed: readonly string[];
  readonly followUpQuestion: string;
  readonly suggestedGaps: readonly string[];
  readonly provider?: string;
  readonly model?: string;
}

export interface JapaneseCoachHistoryItem {
  readonly role: 'user' | 'sensei';
  readonly text: string;
}

export interface JapaneseCoachRequest {
  readonly mode: 'check' | 'roleplay';
  readonly level: 'N5' | 'N4' | 'N3';
  readonly scenario: 'konbini' | 'kuyakusho' | 'school' | 'interview' | 'free';
  readonly userMessage: string;
  readonly history?: readonly JapaneseCoachHistoryItem[];
}

export interface JapaneseCoachResponse {
  readonly replyJa: string;
  readonly furigana: string;
  readonly translationRu: string;
  readonly corrections: readonly string[];
  readonly explanationRu: string;
  readonly vocabToSave: ReadonlyArray<{ readonly front: string; readonly back: string }>;
  readonly provider?: string;
  readonly model?: string;
}

export interface WeeklyCoachRequest {
  readonly daysToFlight: number;
  readonly coePct: number;
  readonly debtPaidPct: number;
  readonly jpWeekHours: number;
  readonly jpTargetWeekHours: number;
  readonly jpTotalHours: number;
  readonly dotnetReviewed7d: number;
  readonly openTechGaps: number;
  readonly crmActive: number;
  readonly crmStale: number;
  readonly habitAvgPct7d: number;
  readonly focusMinutes7d: number;
  readonly docsReadyPct: number;
  readonly activeRisksCount: number;
}

export interface WeeklyCoachResponse {
  readonly riskLevel: 'low' | 'medium' | 'high';
  readonly diagnosis: string;
  readonly nextWeekActions: readonly string[];
  readonly protocolHint: string;
  readonly provider?: string;
  readonly model?: string;
}

export interface LiveFxRateResponse {
  readonly rubPerJpy: number;
  readonly asOf: string;
  readonly source: string;
  readonly cached?: boolean;
}

export type ApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string; readonly offline?: boolean };

const AI_BASE_STORAGE_KEY = 'jp-los:ai-api-base';

export function validateAiApiBase(raw: string): {
  readonly ok: boolean;
  readonly normalized: string;
  readonly error?: string;
} {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed === '') {
    return { ok: true, normalized: '' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return {
        ok: false,
        normalized: '',
        error: 'Не указывайте логин или пароль в URL AI-сервера.',
      };
    }
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) {
      return { ok: true, normalized: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` };
    }
    return {
      ok: false,
      normalized: '',
      error: 'Разрешён только защищённый адрес https:// (или http://localhost для локального сервера).',
    };
  } catch {
    return {
      ok: false,
      normalized: '',
      error: 'Некорректный URL. Пример: https://your-proxy.run.app',
    };
  }
}

export function getAiApiBase(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(AI_BASE_STORAGE_KEY);
      if (saved && saved.trim() !== '') {
        const checked = validateAiApiBase(saved);
        if (checked.ok && checked.normalized !== '') return checked.normalized;
      }
    }
  } catch {
    /* ignore storage errors */
  }
  const envBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE === 'string'
      ? import.meta.env.VITE_API_BASE
      : '';
  const checkedEnv = validateAiApiBase(envBase);
  return checkedEnv.ok ? checkedEnv.normalized : '';
}

let cachedStatus: {
  base: string;
  at: number;
  available: boolean;
  offline: boolean;
  providers: readonly string[];
  model: string | null;
} | null = null;
const STATUS_TTL_MS = 60_000;

export const AI_PROVIDER_LABELS: Readonly<Record<string, string>> = {
  gemini: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  'cloudflare-ai': 'Cloudflare AI',
};

export function formatAiProviderLabel(id: string): string {
  return AI_PROVIDER_LABELS[id] ?? id;
}

export function formatAiModelLabel(model?: string | null): string {
  const clean = typeof model === 'string' ? model.trim() : '';
  if (!clean) return '';
  return clean.replace(/^(?:@cf\/)?(?:openai|qwen|meta|meta-llama|google|anthropic)\//i, '');
}

export function formatAiSourceLabel(provider?: string | null, model?: string | null): string {
  const prov = typeof provider === 'string' && provider.trim() ? formatAiProviderLabel(provider.trim()) : '';
  const shortModel = formatAiModelLabel(model);
  if (prov && shortModel) return `${prov} · ${shortModel}`;
  return prov || shortModel || 'AI';
}

export function setAiApiBase(raw: string): {
  readonly ok: boolean;
  readonly normalized: string;
  readonly error?: string;
} {
  const checked = validateAiApiBase(raw);
  if (!checked.ok) return checked;
  try {
    if (typeof localStorage !== 'undefined') {
      if (checked.normalized === '') {
        localStorage.removeItem(AI_BASE_STORAGE_KEY);
      } else {
        localStorage.setItem(AI_BASE_STORAGE_KEY, checked.normalized);
      }
    }
  } catch {
    /* ignore */
  }
  cachedStatus = null;
  return checked;
}

function apiUrl(path: string): string {
  const base = getAiApiBase();
  return base ? `${base}${path}` : path;
}

async function callJsonApi<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 25000,
): Promise<ApiResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      error: 'Нет сети — используется встроенный офлайн-режим.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(apiUrl(path), {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        offline: true,
        error: 'Статическая сборка: используется встроенный офлайн-режим.',
      };
    }
    const payload = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        error: payload?.error || `Ошибка сервера (${res.status}).`,
      };
    }
    return { ok: true, data: payload };
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      offline: !aborted,
      error: aborted
        ? 'Сервер AI-тренера отвечал слишком долго. Попробуйте ещё раз.'
        : 'Нет связи с сервером AI-тренера — работает встроенный офлайн-режим.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkCoachStatus(force = false): Promise<{
  readonly available: boolean;
  readonly offline: boolean;
  readonly base: string;
  readonly providers: readonly string[];
  readonly model: string | null;
}> {
  const base = getAiApiBase();
  if (!force && cachedStatus && cachedStatus.base === base && Date.now() - cachedStatus.at < STATUS_TTL_MS) {
    return {
      available: cachedStatus.available,
      offline: cachedStatus.offline,
      base,
      providers: cachedStatus.providers,
      model: cachedStatus.model,
    };
  }
  const res = await callJsonApi<{ available: boolean; providers?: unknown; model?: unknown }>(
    '/api/coach/status',
    { method: 'GET' },
    3500,
  );
  const available = res.ok ? Boolean(res.data.available) : false;
  const rawProviders = res.ok && Array.isArray(res.data.providers)
    ? res.data.providers.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : available
      ? ['gemini']
      : [];
  const rawModel =
    res.ok && typeof res.data.model === 'string' && res.data.model.trim().length > 0
      ? res.data.model.trim()
      : null;
  const next = !res.ok
    ? {
        base,
        at: Date.now(),
        available: false,
        offline: Boolean(res.offline),
        providers: [] as readonly string[],
        model: null,
      }
    : { base, at: Date.now(), available, offline: false, providers: rawProviders, model: rawModel };
  cachedStatus = next;
  return {
    available: next.available,
    offline: next.offline,
    base,
    providers: next.providers,
    model: next.model,
  };
}

export function requestDotnetCoach(req: DotnetCoachRequest): Promise<ApiResult<DotnetCoachResponse>> {
  return callJsonApi<DotnetCoachResponse>('/api/coach/dotnet', {
    method: 'POST',
    body: JSON.stringify(req),
  }, 35_000);
}

export function requestJapaneseCoach(
  req: JapaneseCoachRequest,
): Promise<ApiResult<JapaneseCoachResponse>> {
  return callJsonApi<JapaneseCoachResponse>('/api/coach/japanese', {
    method: 'POST',
    body: JSON.stringify(req),
  }, 35_000);
}

export function requestWeeklyCoach(req: WeeklyCoachRequest): Promise<ApiResult<WeeklyCoachResponse>> {
  return callJsonApi<WeeklyCoachResponse>('/api/coach/weekly', {
    method: 'POST',
    body: JSON.stringify(req),
  }, 35_000);
}

export function requestMentorCoach(req: MentorCoachRequest): Promise<ApiResult<MentorCoachResponse>> {
  return callJsonApi<MentorCoachResponse>('/api/coach/mentor', {
    method: 'POST',
    body: JSON.stringify(req),
  }, 35_000);
}

export function fetchLiveJpyRubRate(): Promise<ApiResult<LiveFxRateResponse>> {
  return callJsonApi<LiveFxRateResponse>('/api/fx/jpy-rub', { method: 'GET' }, 8000);
}
