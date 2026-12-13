import { useEffect, useState } from 'preact/hooks';
import {
  checkCoachStatus,
  requestDotnetCoach,
  requestJapaneseCoach,
  type DotnetCoachResponse,
  type JapaneseCoachHistoryItem,
  type JapaneseCoachResponse,
} from './aiClient';
import { evaluateDotnetOffline, replyJapaneseOffline } from './offlineCoach';
import { speakJapanese } from './ops';

/* ── 1. Гибридный коуч .NET (Gemini AI при наличии сервера + Офлайн-рубрикатор всегда) ── */

export interface DotnetAiCoachProps {
  readonly mode: 'cr' | 'why' | 'card';
  readonly topic?: string;
  readonly prompt: string;
  readonly reference?: string;
  readonly userAnswer: string;
  readonly compact?: boolean;
  readonly onAddGap?: (gapText: string) => void;
  readonly onStudyCredit?: (minutes: number, source: 'offline' | 'gemini') => void;
}

export function DotnetAiCoach({
  mode,
  topic,
  prompt,
  reference,
  userAnswer,
  compact = false,
  onAddGap,
  onStudyCredit,
}: DotnetAiCoachProps) {
  const [aiAvailable, setAiAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<'offline' | 'gemini'>('offline');
  const [result, setResult] = useState<DotnetCoachResponse | null>(null);
  const [addedGaps, setAddedGaps] = useState<readonly string[]>([]);

  useEffect(() => {
    let alive = true;
    void checkCoachStatus().then((st) => {
      if (alive) setAiAvailable(st.available);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    setResult(null);
    setError(null);
    setAddedGaps([]);
  }, [prompt]);

  const handleReview = async (preferAi: boolean): Promise<void> => {
    if (!userAnswer.trim()) {
      setError('Сначала напишите свой разбор или ответ выше.');
      return;
    }
    setError(null);
    const req = { mode, topic, prompt, reference, userAnswer };
    if (!preferAi || !aiAvailable) {
      setSource('offline');
      setResult(evaluateDotnetOffline(req));
      onStudyCredit?.(5, 'offline');
      return;
    }
    setBusy(true);
    const res = await requestDotnetCoach(req);
    setBusy(false);
    if (!res.ok) {
      setSource('offline');
      setResult(evaluateDotnetOffline(req));
      onStudyCredit?.(5, 'offline');
      if (!res.offline) setError(res.error);
      return;
    }
    setSource('gemini');
    setResult(res.data);
    onStudyCredit?.(5, 'gemini');
  };

  return (
    <div class={compact ? 'd-ai d-ai--compact' : 'd-ai'}>
      <div class="d-ai__bar">
        <span class="d-ai__label">
          {aiAvailable ? 'Разбор тимлида (.NET · AI + офлайн)' : 'Офлайн-разбор ответа (.NET)'}
        </span>
        <div class="d-row-gap-6">
          <button
            type="button"
            class={aiAvailable ? 'd-btn d-btn--sm' : 'd-btn d-btn--sm d-btn--acc'}
            disabled={busy}
            onClick={() => void handleReview(false)}
          >
            Проверить офлайн
          </button>
          {aiAvailable ? (
            <button
              type="button"
              class="d-btn d-btn--sm d-btn--acc"
              disabled={busy}
              onClick={() => void handleReview(true)}
            >
              {busy ? 'Проверяю…' : 'Сверить с AI'}
            </button>
          ) : null}
        </div>
      </div>

      {error ? <p class="d-ai__err">{error}</p> : null}

      {result ? (
        <div class="d-ai__card">
          <div class="d-ai__head">
            <strong
              class={`d-num ${result.score >= 7 ? 'is-pos' : result.score >= 4 ? 'is-acc' : 'is-neg'}`}
            >
              Оценка: {result.score}/10 · {source === 'gemini' ? 'Gemini AI' : 'Офлайн'}
            </strong>
            <span class="d-ai__verdict">{result.verdict}</span>
          </div>

          {result.strengths.length > 0 ? (
            <div class="d-ai__sec">
              <span class="d-ai__sec-lbl is-pos">Сильные стороны</span>
              <ul class="d-ai__ul">
                {result.strengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.missed.length > 0 ? (
            <div class="d-ai__sec">
              <span class="d-ai__sec-lbl is-neg">Упущено / риски на собесе</span>
              <ul class="d-ai__ul">
                {result.missed.map((m, idx) => (
                  <li key={idx}>{m}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.followUpQuestion ? (
            <div class="d-ai__followup">
              <span class="d-ai__sec-lbl">Дожим тимлида:</span>
              <p>{result.followUpQuestion}</p>
            </div>
          ) : null}

          {result.suggestedGaps.length > 0 && onAddGap ? (
            <div class="d-ai__gaps">
              <span class="d-ai__sec-lbl">Добавить в техпробелы:</span>
              <div class="d-ai__gap-list">
                {result.suggestedGaps.map((g) => {
                  const isAdded = addedGaps.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      class="d-btn d-btn--sm"
                      disabled={isAdded}
                      onClick={() => {
                        onAddGap(g);
                        setAddedGaps((prev) => [...prev, g]);
                      }}
                    >
                      {isAdded ? `✓ ${g}` : `+ ${g}`}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ── 2. Гибридный сэнсэй японского (Gemini AI + Офлайн-тренажёр ролевых диалогов) ── */

export interface JapaneseAiSenseiProps {
  readonly onSaveVocab: (front: string, back: string) => void;
  readonly onNotify: (msg: string) => void;
  readonly onStudyCredit?: (minutes: number, source: 'offline' | 'gemini') => void;
}

const SCENARIOS = [
  { id: 'konbini', label: 'Конбини (コンビニ)', starter: 'すみません、このお弁当を温めてください。' },
  { id: 'kuyakusho', label: 'Мэрия (区役所)', starter: '住所の登録をしたいのですが、どこで手続きできますか。' },
  { id: 'school', label: 'Школа (日本語学校)', starter: '先生、明日の宿題について質問があります。' },
  { id: 'interview', label: 'IT-собес (面接)', starter: 'はじめまして。C#と.NETでバックエンドを開発しています。' },
  { id: 'free', label: 'Свободная фраза', starter: '来年、日本へ行って日本語学校で勉強する予定です。' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

export function JapaneseAiSensei({
  onSaveVocab,
  onNotify,
  onStudyCredit,
}: JapaneseAiSenseiProps) {
  const [mode, setMode] = useState<'roleplay' | 'check'>('roleplay');
  const [level, setLevel] = useState<'N5' | 'N4' | 'N3'>('N5');
  const [scenario, setScenario] = useState<ScenarioId>('konbini');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<
    ReadonlyArray<{
      readonly id: string;
      readonly user: string;
      readonly source: 'offline' | 'gemini';
      readonly res: JapaneseCoachResponse;
    }>
  >([]);
  const [savedKeys, setSavedKeys] = useState<readonly string[]>([]);

  useEffect(() => {
    let alive = true;
    void checkCoachStatus().then((st) => {
      if (alive) setAiAvailable(st.available);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submitMessage = async (e: Event): Promise<void> => {
    e.preventDefault();
    const msg = input.trim();
    if (!msg || busy) return;
    setError(null);

    const apiHistory: JapaneseCoachHistoryItem[] = history.flatMap((h) => [
      { role: 'user' as const, text: h.user },
      { role: 'sensei' as const, text: h.res.replyJa },
    ]);
    const req = { mode, level, scenario, userMessage: msg, history: apiHistory };

    if (!aiAvailable) {
      const offlineRes = replyJapaneseOffline(req);
      setHistory((prev) => [
        ...prev,
        { id: `${Date.now()}`, user: msg, source: 'offline', res: offlineRes },
      ]);
      onStudyCredit?.(3, 'offline');
      setInput('');
      return;
    }

    setBusy(true);
    const res = await requestJapaneseCoach(req);
    setBusy(false);

    if (!res.ok) {
      const offlineRes = replyJapaneseOffline(req);
      setHistory((prev) => [
        ...prev,
        { id: `${Date.now()}`, user: msg, source: 'offline', res: offlineRes },
      ]);
      onStudyCredit?.(3, 'offline');
      setInput('');
      if (!res.offline) setError(res.error);
      return;
    }

    setHistory((prev) => [
      ...prev,
      { id: `${Date.now()}`, user: msg, source: 'gemini', res: res.data },
    ]);
    onStudyCredit?.(3, 'gemini');
    setInput('');
  };

  const curScenario = SCENARIOS.find((s) => s.id === scenario) ?? SCENARIOS[0];

  return (
    <section class="d-card d-ai-jp" aria-label="Сэнсэй и диалоги японского">
      <div class="d-ai__bar">
        <div>
          <strong class="d-ai__title">
            {aiAvailable ? 'AI-сэнсэй японского (Gemini · N5–N3)' : 'Сэнсэй-тренажёр диалогов (Офлайн · N5–N3)'}
          </strong>
          <p class="d-muted-sm">
            {aiAvailable
              ? 'Живая проверка фраз и ролевые диалоги перед переездом · сохранение слов в FSRS'
              : 'Офлайн-сценарии (конбини, мэрия, школа, IT-собес) с проверкой вежливости и озвучкой · живой Gemini подключается в Настройках → URL AI-сервера'}
          </p>
        </div>
        {history.length > 0 ? (
          <button type="button" class="d-btn d-btn--sm" onClick={() => setHistory([])}>
            Очистить диалог
          </button>
        ) : null}
      </div>

      <div class="d-ai-jp__controls">
        <div class="d-seg d-seg--sm" role="group" aria-label="Режим сэнсэя">
          <button
            type="button"
            class={mode === 'roleplay' ? 'is-on' : ''}
            onClick={() => setMode('roleplay')}
          >
            Ролевой диалог
          </button>
          <button
            type="button"
            class={mode === 'check' ? 'is-on' : ''}
            onClick={() => setMode('check')}
          >
            Проверка фразы
          </button>
        </div>

        <div class="d-seg d-seg--sm" role="group" aria-label="Уровень JLPT">
          {(['N5', 'N4', 'N3'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              class={level === lvl ? 'is-on' : ''}
              onClick={() => setLevel(lvl)}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      <div class="d-cats d-mt-8" role="group" aria-label="Сценарий">
        {SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            class={scenario === sc.id ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
            onClick={() => setScenario(sc.id)}
          >
            {sc.label}
          </button>
        ))}
      </div>

      <form class="d-form d-form--col d-mt-10" onSubmit={submitMessage}>
        <textarea
          class="d-ta"
          rows={2}
          placeholder={`Напишите на японском, например: ${curScenario.starter}`}
          value={input}
          onInput={(e) => setInput(e.currentTarget.value)}
        />
        <div class="d-row-between">
          <button
            type="button"
            class="d-link-btn"
            onClick={() => setInput(curScenario.starter)}
          >
            Подставить пример фразы
          </button>
          <button type="submit" class="d-btn d-btn--sm d-btn--acc" disabled={busy || !input.trim()}>
            {busy ? 'Сэнсэй отвечает…' : mode === 'roleplay' ? 'Ответить сэнсэю' : 'Проверить фразу'}
          </button>
        </div>
      </form>

      {error ? <p class="d-ai__err d-mt-8">{error}</p> : null}

      {history.length > 0 ? (
        <div class="d-ai-jp__feed d-mt-12">
          {[...history].reverse().map((turn) => (
            <article key={turn.id} class="d-ai-jp__turn">
              <div class="d-ai-jp__user">
                <span class="d-ai__sec-lbl">
                  Вы ({turn.source === 'gemini' ? 'Gemini AI' : 'Офлайн'}):
                </span>{' '}
                {turn.user}
              </div>

              <div class="d-ai-jp__reply">
                <div class="d-row-between">
                  <strong class="d-ai-jp__ja" lang="ja">
                    {turn.res.replyJa}
                  </strong>
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => speakJapanese(turn.res.replyJa)}
                  >
                    🔊 Озвучить
                  </button>
                </div>
                {turn.res.furigana && turn.res.furigana !== turn.res.replyJa ? (
                  <p class="d-ai-jp__furi" lang="ja">
                    {turn.res.furigana}
                  </p>
                ) : null}
                <p class="d-ai-jp__ru">{turn.res.translationRu}</p>
              </div>

              {turn.res.corrections.length > 0 ? (
                <div class="d-ai__sec">
                  <span class="d-ai__sec-lbl is-acc">Правки сэнсэя</span>
                  <ul class="d-ai__ul">
                    {turn.res.corrections.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {turn.res.explanationRu ? (
                <p class="d-muted-sm">{turn.res.explanationRu}</p>
              ) : null}

              {turn.res.vocabToSave.length > 0 ? (
                <div class="d-ai__gaps">
                  <span class="d-ai__sec-lbl">Сохранить в FSRS-колоду:</span>
                  <div class="d-ai__gap-list">
                    {turn.res.vocabToSave.map((v) => {
                      const key = `${v.front}|${v.back}`;
                      const saved = savedKeys.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          class="d-btn d-btn--sm"
                          disabled={saved}
                          onClick={() => {
                            onSaveVocab(v.front, v.back);
                            setSavedKeys((prev) => [...prev, key]);
                            onNotify(`Добавлено в колоду JP: ${v.front}`);
                          }}
                        >
                          {saved ? `✓ ${v.front}` : `+ ${v.front} — ${v.back}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
