// ══════════════════════════════════════════════════════════════════════════════
// КЛИЕНТ ОПЦИОНАЛЬНОГО СЕРВЕРНОГО AI-ТРЕНЕРА И ЖИВОГО КУРСА JPY/RUB
// При офлайне или статическом деплое (GitHub Pages) все вызовы мягко возвращают
// понятное сообщение, а офлайн-ядро Life OS продолжает работать на 100%.
// ══════════════════════════════════════════════════════════════════════════════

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

async function callJsonApi<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 25000,
): Promise<ApiResult<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      error: 'Сейчас нет сети. Все офлайн-тренажёры и база данных работают локально.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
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
        error: 'Сервер AI-тренера недоступен в статической сборке. Работает офлайн-режим.',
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
        : 'Нет связи с сервером AI-тренера. Офлайн-тренажёры продолжают работать.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkCoachStatus(): Promise<{ available: boolean; offline: boolean }> {
  const res = await callJsonApi<{ available: boolean }>('/api/coach/status', { method: 'GET' }, 4000);
  if (!res.ok) return { available: false, offline: Boolean(res.offline) };
  return { available: Boolean(res.data.available), offline: false };
}

export function requestDotnetCoach(req: DotnetCoachRequest): Promise<ApiResult<DotnetCoachResponse>> {
  return callJsonApi<DotnetCoachResponse>('/api/coach/dotnet', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function requestJapaneseCoach(
  req: JapaneseCoachRequest,
): Promise<ApiResult<JapaneseCoachResponse>> {
  return callJsonApi<JapaneseCoachResponse>('/api/coach/japanese', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function requestWeeklyCoach(req: WeeklyCoachRequest): Promise<ApiResult<WeeklyCoachResponse>> {
  return callJsonApi<WeeklyCoachResponse>('/api/coach/weekly', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function fetchLiveJpyRubRate(): Promise<ApiResult<LiveFxRateResponse>> {
  return callJsonApi<LiveFxRateResponse>('/api/fx/jpy-rub', { method: 'GET' }, 8000);
}
