import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error — pure JS Cloudflare Worker module without external deps
import worker from '../../cloudflare-worker/worker.js';

const GH_ORIGIN = 'https://kuro-archive.github.io';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Cloudflare Worker AI & FX proxy', () => {
  it('handles CORS preflight for allowed origins and blocks foreign origins with 403', async () => {
    const okRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'OPTIONS',
        headers: { Origin: GH_ORIGIN },
      }),
      {},
    );
    expect(okRes.status).toBe(204);
    expect(okRes.headers.get('Access-Control-Allow-Origin')).toBe(GH_ORIGIN);

    const blockedRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
        body: '{}',
      }),
      { GEMINI_API_KEY: 'test-key' },
    );
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('rejects direct POST without Origin header unless ALLOW_NO_ORIGIN is enabled', async () => {
    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tone: 'tough', question: 'test' }),
      }),
      { GEMINI_API_KEY: 'test-key' },
    );
    expect(res.status).toBe(403);
  });

  it('reports coach availability and active primary model accurately via /api/coach/status', async () => {
    const offRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/status', {
        method: 'GET',
        headers: { Origin: GH_ORIGIN },
      }),
      {},
    );
    expect(offRes.status).toBe(200);
    expect(await offRes.json()).toEqual({ available: false, model: 'openai/gpt-oss-120b', providers: [] });

    const groqFirstRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/status', {
        method: 'GET',
        headers: { Origin: GH_ORIGIN },
      }),
      { GROQ_API_KEY: 'groq-key', GEMINI_API_KEY: 'gem-key', AI: { run: vi.fn() } },
    );
    expect(await groqFirstRes.json()).toEqual({
      available: true,
      model: 'openai/gpt-oss-120b',
      providers: ['groq', 'gemini', 'cloudflare-ai'],
    });

    const onRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/status', {
        method: 'GET',
        headers: { Origin: GH_ORIGIN },
      }),
      { GEMINI_API_KEY: 'test-key' },
    );
    expect(await onRes.json()).toEqual({
      available: true,
      model: 'gemini-4-hydrogen',
      providers: ['gemini'],
    });

    const cfOnlyRes = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/status', {
        method: 'GET',
        headers: { Origin: GH_ORIGIN },
      }),
      { AI: { run: vi.fn() } },
    );
    expect(await cfOnlyRes.json()).toEqual({
      available: true,
      model: '@cf/openai/gpt-oss-120b',
      providers: ['cloudflare-ai'],
    });
  });

  it('enforces 503 missing key, 400 invalid input, and 413 payload size cap', async () => {
    const noKey = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/dotnet', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'q', userAnswer: 'a' }),
      }),
      {},
    );
    expect(noKey.status).toBe(503);

    const badInput = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/dotnet', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '', userAnswer: '' }),
      }),
      { GEMINI_API_KEY: 'test-key' },
    );
    expect(badInput.status).toBe(400);

    const tooBig = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'x'.repeat(70_000) }),
      }),
      { GEMINI_API_KEY: 'test-key' },
    );
    expect(tooBig.status).toBe(413);
  });

  it('proxies /api/coach/mentor to Gemini via x-goog-api-key header and returns sanitized JSON', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: 'Закрой 1 урок N5 прямо сейчас',
                      realityCheck: 'Долг под контролем, но по японскому просадка.',
                      warning: 'Платёж через 3 дня',
                      actions: [
                        { title: 'Урок N5 + 15м FSRS', durationMin: 25, timerMode: 'jp', section: 'japanese' },
                      ],
                      followUp: 'Стартуй таймер!',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tone: 'tough',
          question: 'Дай пинок',
          context: { today: '2026-12-13', daysToFlight: 650 },
        }),
      }),
      { GEMINI_API_KEY: 'secret-gemini-key' },
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { headline: string; actions: Array<{ section: string }> };
    expect(data.headline).toBe('Закрой 1 урок N5 прямо сейчас');
    expect(data.actions[0]?.section).toBe('japanese');

    // API key must travel in header, never in URL query string
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).not.toContain('secret-gemini-key');
    expect((calledInit?.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-gemini-key');
  });

  it('fetches live JPY/RUB from CBR with fallback to open.er-api.com', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('CBR timeout'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rates: { RUB: 0.6145 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/fx/jpy-rub', {
        method: 'GET',
        headers: { Origin: GH_ORIGIN },
      }),
      {},
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { rubPerJpy: number; source: string };
    expect(body.rubPerJpy).toBe(0.6145);
    expect(body.source).toBe('ExchangeRate API');
  });

  it('falls back to gemini-2.5-flash on 404 and skips thought parts when parsing JSON', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: 'models/gemini-4-hydrogen is not found for API version v1beta' } }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: 'Internal reasoning text not JSON' },
                    {
                      text: JSON.stringify({
                        headline: 'План на сегодня готов',
                        realityCheck: 'Японский идёт ровно.',
                        warning: '',
                        actions: [{ title: '15м кандзи', durationMin: 15, timerMode: 'jp', section: 'japanese' }],
                        followUp: 'Начинай.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tone: 'calm', question: 'План', context: {} }),
      }),
      { GEMINI_API_KEY: 'secret-key' },
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { headline: string };
    expect(data.headline).toBe('План на сегодня готов');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/models/gemini-4-hydrogen:generateContent');
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain('/models/gemini-2.5-flash:generateContent');
  });

  it('falls back to gemini-2.5-flash-lite when earlier models return 404 or 429 quota exceeded', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'not found' } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'You exceeded your current quota' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        headline: 'Ответ с lite-модели',
                        realityCheck: 'Квота на основной закончилась, сработал резерв.',
                        warning: '',
                        actions: [{ title: '10м повторение', durationMin: 10, timerMode: 'jp', section: 'japanese' }],
                        followUp: 'Продолжай.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tone: 'calm', question: 'План', context: {} }),
      }),
      { GEMINI_API_KEY: 'secret-key' },
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { headline: string };
    expect(data.headline).toBe('Ответ с lite-модели');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toContain('/models/gemini-2.5-flash-lite:generateContent');
  });

  it('propagates exact Gemini error detail with model name without fallback on 400 errors', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: 'User location is not supported for the API use.' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tone: 'calm', question: 'План', context: {} }),
      }),
      { GEMINI_API_KEY: 'secret-key' },
    );

    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('Gemini HTTP 400 (gemini-4-hydrogen)');
    expect(body.error).toContain('User location is not supported');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('prioritizes Groq openai/gpt-oss-120b with reasoning_effort and expanded realityCheck limit', async () => {
    const longAnalysis = 'А'.repeat(1050);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  headline: 'Сначала закрой пробел по японскому',
                  realityCheck: longAnalysis,
                  warning: 'До платежа Т-Банка 4 дня',
                  actions: [{ title: '20м Хирагана + 10м FSRS', durationMin: 30, timerMode: 'jp', section: 'japanese' }],
                  followUp: 'Начинаешь сейчас или после смены?',
                  memoryToSave: ['Смены заканчиваются в 21:00'],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tone: 'tough', question: 'Почему я буксую?', context: { daysToFlight: 640 } }),
      }),
      { GROQ_API_KEY: 'secret-groq-key', GEMINI_API_KEY: 'secret-gem-key' },
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      provider: string;
      model: string;
      realityCheck: string;
      memoryToSave: string[];
    };
    expect(data.provider).toBe('groq');
    expect(data.model).toBe('openai/gpt-oss-120b');
    expect(data.realityCheck.length).toBe(1050);
    expect(data.memoryToSave).toEqual(['Смены заканчиваются в 21:00']);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((calledInit?.headers as Record<string, string>)['Authorization']).toBe('Bearer secret-groq-key');
    const sentBody = JSON.parse(String(calledInit?.body)) as Record<string, unknown>;
    expect(sentBody.model).toBe('openai/gpt-oss-120b');
    expect(sentBody.reasoning_effort).toBe('medium');
    expect(sentBody.max_completion_tokens).toBe(2400);
    expect(sentBody.response_format).toEqual({ type: 'json_object' });
  });

  it('cascades from Groq 429 through Gemini 429 to Cloudflare Workers AI (@cf/openai/gpt-oss-120b) and returns memoryToSave', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // Groq returns 429 across all 4 Groq models
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'groq limit 1' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'groq limit 2' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'groq limit 3' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'groq limit 4' } }), { status: 429 }))
      // Gemini also returns 429 across all 4 models in Gemini chain
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'quota 1' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'quota 2' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'quota 3' } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'quota 4' } }), { status: 429 }));

    const aiRun = vi.fn().mockResolvedValueOnce({
      output: [
        { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'thinking' }] },
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                headline: 'План после смены от Cloudflare AI',
                realityCheck: 'Учёл твой график 2/2 из памяти.',
                warning: '',
                actions: [{ title: '15м кандзи', durationMin: 15, timerMode: 'jp', section: 'japanese' }],
                followUp: 'Держим темп.',
                memoryToSave: ['Работает в сменах 2/2, после смены свободно 40 минут'],
              }),
            },
          ],
        },
      ],
    });

    const res = await worker.fetch(
      new Request('https://jp-los-ai.workers.dev/api/coach/mentor', {
        method: 'POST',
        headers: { Origin: GH_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tone: 'calm',
          question: 'Работаю 2/2, после смены есть 40 минут',
          memories: ['Цель — переезд к 2028-10-01'],
          context: {},
        }),
      }),
      { GEMINI_API_KEY: 'gem-key', GROQ_API_KEY: 'groq-key', AI: { run: aiRun } },
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      headline: string;
      provider: string;
      model: string;
      memoryToSave: string[];
    };
    expect(data.headline).toBe('План после смены от Cloudflare AI');
    expect(data.provider).toBe('cloudflare-ai');
    expect(data.model).toBe('@cf/openai/gpt-oss-120b');
    expect(data.memoryToSave).toEqual(['Работает в сменах 2/2, после смены свободно 40 минут']);
    expect(fetchSpy).toHaveBeenCalledTimes(8);
    expect(aiRun).toHaveBeenCalledTimes(1);
    expect(String(aiRun.mock.calls[0]?.[0])).toBe('@cf/openai/gpt-oss-120b');
    // Verify long-term memory was injected into user prompt sent to Workers AI
    const cfArgs = aiRun.mock.calls[0]?.[1] as { messages: Array<{ content: string }> };
    expect(cfArgs.messages[1]?.content).toContain('Цель — переезд к 2028-10-01');
  });
});

