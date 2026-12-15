import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  checkCoachStatus,
  formatAiModelLabel,
  formatAiProviderLabel,
  formatAiSourceLabel,
  requestMentorCoach,
  type MentorActionItem,
  type MentorCoachResponse,
  type MentorHistoryItem,
  type MentorTone,
} from './aiClient';
import type { MentorChatTurn, UiApi } from './data';
import type { DayMode } from './dayMode';
import {
  buildMentorContext,
  generateMentorNudgeOffline,
  MENTOR_MAX_HISTORY,
  MENTOR_MAX_MEMORIES,
  MENTOR_PROMPT_HISTORY,
  mergeMentorMemories,
} from './mentorContext';
import { ModalPortal } from './ModalPortal';
import type { MoneyPort, Ymd } from './model';
import { addTaskReturningId, recordStudyActivity, startNowTimer } from './ops';
import type { RiskAlert } from './riskRadar';

export interface MentorModalProps {
  readonly today: Ymd;
  readonly dayMode: DayMode;
  readonly ui: UiApi;
  readonly money: Pick<MoneyPort, 'connected' | 'view'>;
  readonly risks: readonly RiskAlert[];
  readonly onNavigate: (path: string) => void;
  readonly onClose: () => void;
  readonly onNotify: (message: string) => void;
}

const TONES: ReadonlyArray<{ readonly id: MentorTone; readonly label: string; readonly hint: string }> = [
  { id: 'calm', label: 'Спокойный', hint: 'Трезвый разбор без давления' },
  { id: 'tough', label: 'Жёсткий пинок', hint: 'Прямо вскрывает просадки' },
  { id: 'crisis', label: 'Антикризис', hint: 'Минимум выживания на 15–30м' },
];

const QUICK_PROMPTS: readonly string[] = [
  'Дай конкретный пинок на сегодня по моим цифрам',
  'Где я сейчас сильнее всего сливаю темп к Японии?',
  'Собери реалистичный план после смены на 45 минут',
  'Что горит по долгам, документам CoE и дедлайнам?',
];

const SECTION_LABEL: Record<MentorActionItem['section'], string> = {
  '': 'Главная',
  finance: 'Финансы',
  dotnet: '.NET',
  japanese: 'Японский',
  projects: 'План JP28',
  study: 'Учёба',
};

function restoreReplyFromHistory(turns: readonly MentorChatTurn[]): {
  readonly reply: MentorCoachResponse | null;
  readonly lastQuestion: string | null;
  readonly provider: string | null;
  readonly model: string | null;
} {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const t = turns[i]!;
    if (t.role === 'mentor') {
      const prevUser = i > 0 && turns[i - 1]?.role === 'user' ? turns[i - 1]!.text : null;
      return {
        reply: {
          headline: t.headline ?? 'Продолжение прошлой консультации',
          realityCheck: t.text,
          warning: t.warning ?? '',
          actions: t.actions ?? [],
          followUp: t.followUp ?? '',
          provider: t.provider,
          model: t.model,
        },
        lastQuestion: prevUser,
        provider: t.provider ?? null,
        model: t.model ?? null,
      };
    }
  }
  return { reply: null, lastQuestion: null, provider: null, model: null };
}

export function MentorModal({
  today,
  dayMode,
  ui,
  money,
  risks,
  onNavigate,
  onClose,
  onNotify,
}: MentorModalProps) {
  const defaultTone: MentorTone = dayMode === 'low' ? 'crisis' : 'tough';
  const savedHistory = ui.data.mentorHistory;
  const savedMemories = ui.data.mentorMemories;

  const restored = useMemo(() => restoreReplyFromHistory(savedHistory), [savedHistory]);

  const [tone, setTone] = useState<MentorTone>(defaultTone);
  const [question, setQuestion] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(() => restored.lastQuestion);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [justRemembered, setJustRemembered] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(false);
  const [engineMode, setEngineMode] = useState<'offline' | 'live'>(() =>
    restored.provider ? 'live' : 'offline',
  );
  const [activeProvider, setActiveProvider] = useState<string | null>(() => restored.provider);
  const [activeModel, setActiveModel] = useState<string | null>(() => restored.model);
  const [liveAvailable, setLiveAvailable] = useState<boolean | null>(null);
  const [configuredProviders, setConfiguredProviders] = useState<readonly string[]>([]);
  const [primaryModel, setPrimaryModel] = useState<string | null>(null);
  const [addedTitles, setAddedTitles] = useState<readonly string[]>([]);
  const replyCardRef = useRef<HTMLElement | null>(null);

  const context = useMemo(
    () => buildMentorContext({ today, data: ui.data, money, dayMode, risks }),
    [today, ui.data, money, dayMode, risks],
  );

  const [reply, setReply] = useState<MentorCoachResponse>(() =>
    restored.reply ??
    generateMentorNudgeOffline({
      tone: defaultTone,
      question: QUICK_PROMPTS[0]!,
      context,
      memories: savedMemories.map((m) => m.text),
    }),
  );

  useEffect(() => {
    let active = true;
    void checkCoachStatus().then((st) => {
      if (!active) return;
      setLiveAvailable(st.available);
      setConfiguredProviders(st.providers);
      setPrimaryModel(st.model);
    });
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const scrollReplyIntoView = (): void => {
    window.requestAnimationFrame(() => {
      replyCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const persistTurnPair = (
    userText: string,
    res: MentorCoachResponse,
    provider?: string,
    model?: string | null,
  ): void => {
    const now = Date.now();
    const userTurn: MentorChatTurn = {
      id: `mt_u_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: userText,
      at: now,
    };
    const mentorTurn: MentorChatTurn = {
      id: `mt_m_${(now + 1).toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'mentor',
      text: res.realityCheck,
      at: now + 1,
      headline: res.headline,
      warning: res.warning,
      followUp: res.followUp,
      actions: res.actions,
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
    };
    ui.set('mentorHistory', (prev) => [...prev, userTurn, mentorTurn].slice(-MENTOR_MAX_HISTORY));
  };

  const askMentor = async (
    promptText: string,
    nextTone: MentorTone = tone,
    forceStatusRecheck = false,
  ): Promise<void> => {
    const cleanQ = promptText.trim() || QUICK_PROMPTS[0]!;
    setLoading(true);
    setPendingQuestion(cleanQ);
    setLiveError(null);
    setJustRemembered([]);
    scrollReplyIntoView();

    const promptHistory: readonly MentorHistoryItem[] = savedHistory
      .slice(-MENTOR_PROMPT_HISTORY)
      .map((item) => ({
        role: item.role,
        text: item.role === 'mentor' && item.headline ? `${item.headline}. ${item.text}` : item.text,
      }));
    const memoryTexts = savedMemories.map((m) => m.text);

    try {
      const status =
        forceStatusRecheck || liveAvailable === null
          ? await checkCoachStatus(forceStatusRecheck)
          : { available: liveAvailable, providers: configuredProviders, model: primaryModel };
      if (forceStatusRecheck || liveAvailable === null) {
        setLiveAvailable(status.available);
        setConfiguredProviders(status.providers);
        setPrimaryModel(status.model);
      }

      if (status.available) {
        const res = await requestMentorCoach({
          tone: nextTone,
          question: cleanQ,
          context,
          history: promptHistory,
          memories: memoryTexts,
        });
        if (res.ok) {
          const usedProvider = res.data.provider || status.providers[0] || 'groq';
          const usedModel = res.data.model ?? status.model ?? null;
          setReply(res.data);
          setEngineMode('live');
          setActiveProvider(usedProvider);
          setActiveModel(usedModel);
          setLiveAvailable(true);
          setLastQuestion(cleanQ);
          setLiveError(null);
          persistTurnPair(cleanQ, res.data, usedProvider, usedModel);

          if (res.data.memoryToSave && res.data.memoryToSave.length > 0) {
            const merged = mergeMentorMemories(savedMemories, res.data.memoryToSave, 'auto');
            if (merged.added.length > 0) {
              ui.set('mentorMemories', merged.next);
              setJustRemembered(merged.added.map((m) => m.text));
            }
          }

          recordStudyActivity(ui.set, today, {
            minutes: 2,
            mode: 'focus',
            habitItems: ui.data.habitItems,
          });
          setQuestion('');
          onNotify(`Ответ Наставника (${formatAiSourceLabel(usedProvider, usedModel)}) · +2 мин`);
          scrollReplyIntoView();
          return;
        }
        // Не проглатываем ошибку AI молча — показываем точную причину и даём офлайн-разбор
        setLiveError(res.error);
      }

      const offlineRes = generateMentorNudgeOffline({
        tone: nextTone,
        question: cleanQ,
        context,
        history: promptHistory,
        memories: memoryTexts,
      });
      setReply(offlineRes);
      setEngineMode('offline');
      setActiveProvider(null);
      setActiveModel(null);
      setLastQuestion(cleanQ);
      persistTurnPair(cleanQ, offlineRes);
      recordStudyActivity(ui.set, today, {
        minutes: 2,
        mode: 'focus',
        habitItems: ui.data.habitItems,
      });
      setQuestion('');
      onNotify(
        status.available
          ? 'AI не ответил — показан офлайн-разбор'
          : 'Разбор Наставника (офлайн) · +2 мин в фокус',
      );
      scrollReplyIntoView();
    } finally {
      setPendingQuestion(null);
      setLoading(false);
    }
  };

  const handleToneChange = (next: MentorTone): void => {
    setTone(next);
    const localPreview = generateMentorNudgeOffline({
      tone: next,
      question: question.trim() || lastQuestion || QUICK_PROMPTS[0]!,
      context,
      history: savedHistory.slice(-MENTOR_PROMPT_HISTORY).map((item) => ({
        role: item.role,
        text: item.text,
      })),
      memories: savedMemories.map((m) => m.text),
    });
    setReply(localPreview);
    setEngineMode('offline');
    setActiveProvider(null);
    setActiveModel(null);
  };

  const addManualMemory = (): void => {
    const clean = memoryDraft.trim();
    if (clean.length < 4) return;
    const merged = mergeMentorMemories(savedMemories, [clean], 'user');
    if (merged.added.length === 0) {
      onNotify('Такой факт уже есть в памяти Наставника');
      return;
    }
    ui.set('mentorMemories', merged.next);
    setMemoryDraft('');
    onNotify('Факт сохранён в память Наставника');
  };

  const removeMemory = (id: string): void => {
    ui.set('mentorMemories', (prev) => prev.filter((m) => m.id !== id));
  };

  const clearMemories = (): void => {
    ui.set('mentorMemories', []);
    setJustRemembered([]);
    onNotify('Досье памяти очищено');
  };

  const startNewDialog = (): void => {
    ui.set('mentorHistory', []);
    setLastQuestion(null);
    setLiveError(null);
    setJustRemembered([]);
    setEngineMode('offline');
    setActiveProvider(null);
    setActiveModel(null);
    setReply(
      generateMentorNudgeOffline({
        tone,
        question: QUICK_PROMPTS[0]!,
        context,
        memories: savedMemories.map((m) => m.text),
      }),
    );
    onNotify('Диалог очищен (долговременная память сохранена)');
  };

  const addActionToTasks = (act: MentorActionItem): void => {
    if (addedTitles.includes(act.title)) return;
    addTaskReturningId(ui.set, 'tasks', act.title, today);
    setAddedTitles((prev) => [...prev, act.title]);
    onNotify('Шаг наставника добавлен в задачи');
  };

  const startActionFocus = (act: MentorActionItem): void => {
    startNowTimer(ui.set, act.durationMin, act.timerMode);
    onNotify(`Фокус запущен: ${act.durationMin} мин`);
    if (act.section !== '') {
      onNavigate(act.section);
    }
    onClose();
  };

  const modeLabel =
    dayMode === 'shift' ? 'Смена' : dayMode === 'low' ? 'Выжат' : 'Обычный';
  const prevHistoryTurns = savedHistory.length > 2 ? savedHistory.slice(0, -2) : [];
  const providersChain = configuredProviders.map(formatAiProviderLabel).join(' → ');
  const readyLabel = formatAiSourceLabel(configuredProviders[0], primaryModel);

  return (
    <ModalPortal>
      <div
        class="d-modal-bg"
        role="dialog"
        aria-modal="true"
        aria-label="Наставник JP28"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div class="d-modal d-modal--mentor">
          <div class="d-modal__grip" aria-hidden="true" />
          <header class="d-modal__head">
            <div>
              <h2 class="d-modal__title">Наставник JP28 · полный контекст</h2>
              <p class="d-wk__sub">
                {modeLabel} · до вылета {context.daysToFlight} дн. · памяти {savedMemories.length} ·{' '}
                {engineMode === 'live' && (activeProvider || activeModel)
                  ? `ответил ${formatAiSourceLabel(activeProvider, activeModel)}`
                  : liveAvailable
                    ? `готов AI · ${readyLabel}`
                    : 'офлайн-ядро (все 6 контуров)'}
              </p>
            </div>
            <button
              type="button"
              class="d-btn d-btn--sm"
              onClick={onClose}
              aria-label="Закрыть наставника"
            >
              ✕
            </button>
          </header>

          <div class="d-modal__body">
            <div class="d-mentor__meta" aria-label="Срез состояния">
              <span>Долг {context.debtPaidPct}%</span>
              <span aria-hidden="true">·</span>
              <span>CoE {context.coePct}%</span>
              <span aria-hidden="true">·</span>
              <span>
                JP 7д {context.jpWeekHours}/{context.jpTargetWeekHours}ч
              </span>
              <span aria-hidden="true">·</span>
              <span>FSRS {context.jpDueCards + context.dotnetDueCards}</span>
              <span aria-hidden="true">·</span>
              <span>Пробелы {context.openTechGaps}</span>
              <span aria-hidden="true">·</span>
              <span>Ритм {context.habitAvgPct7d}%</span>
            </div>

            <div class="d-mentor__tones" role="group" aria-label="Тон обратной связи">
              {TONES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  class={`d-mentor__tone ${tone === t.id ? 'is-on' : ''}`}
                  onClick={() => handleToneChange(t.id)}
                  title={t.hint}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <details class="d-mentor__mem">
              <summary>
                Долговременная память ({savedMemories.length}/{MENTOR_MAX_MEMORIES}) · синхронизируется с Gist
              </summary>
              <div class="d-mentor__mem-body">
                <p class="d-mentor__mem-hint">
                  Наставник запоминает важные факты о вашем графике, ограничениях и договорённостях и
                  подтягивает их в каждый диалог (вместе с последними {MENTOR_PROMPT_HISTORY / 2} парами
                  переписки).
                </p>
                {savedMemories.length > 0 ? (
                  <ul class="d-mentor__mem-list">
                    {savedMemories.map((fact) => (
                      <li key={fact.id} class="d-mentor__mem-item">
                        <span class="d-mentor__mem-text">{fact.text}</span>
                        <span class="d-mentor__mem-tag">
                          {fact.source === 'auto' ? 'авто' : 'вы'}
                        </span>
                        <button
                          type="button"
                          class="d-mentor__mem-del"
                          aria-label={`Удалить факт: ${fact.text}`}
                          onClick={() => removeMemory(fact.id)}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p class="d-mentor__mem-empty">
                    Пока пусто — добавьте факт вручную ниже или расскажите Наставнику о своём режиме.
                  </p>
                )}
                <div class="d-mentor__mem-add">
                  <input
                    type="text"
                    class="d-input d-input--compact"
                    maxLength={160}
                    value={memoryDraft}
                    placeholder="Например: работаю 2/2, после смены свободно 40 мин"
                    onInput={(e) => setMemoryDraft((e.target as HTMLInputElement).value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addManualMemory();
                      }
                    }}
                  />
                  <button
                    type="button"
                    class="d-btn d-btn--xs d-btn--acc"
                    disabled={memoryDraft.trim().length < 4}
                    onClick={addManualMemory}
                  >
                    Запомнить
                  </button>
                  {savedMemories.length > 0 ? (
                    <button
                      type="button"
                      class="d-btn d-btn--xs"
                      onClick={clearMemories}
                    >
                      Очистить
                    </button>
                  ) : null}
                </div>
              </div>
            </details>

            <section
              ref={replyCardRef}
              class={`d-mentor__card${loading ? ' is-loading' : ''}`}
              aria-live="polite"
            >
              {pendingQuestion ? (
                <div class="d-mentor__asked">
                  <span class="d-mentor__asked-lbl">Ваш вопрос · думает…</span>
                  <p class="d-mentor__asked-text">{pendingQuestion}</p>
                </div>
              ) : lastQuestion ? (
                <div class="d-mentor__asked">
                  <span class="d-mentor__asked-lbl">
                    Ваш вопрос ·{' '}
                    {engineMode === 'live'
                      ? `ответ ${formatAiSourceLabel(activeProvider || 'groq', activeModel)}`
                      : 'офлайн-разбор'}
                  </span>
                  <p class="d-mentor__asked-text">{lastQuestion}</p>
                </div>
              ) : null}

              {liveError ? (
                <div class="d-mentor__err" role="alert">
                  <div class="d-mentor__err-copy">
                    <strong>Живой AI не ответил:</strong> {liveError}
                    <small>Ниже показан резервный офлайн-разбор по вашим цифрам.</small>
                  </div>
                  {lastQuestion ? (
                    <button
                      type="button"
                      class="d-btn d-btn--xs"
                      disabled={loading}
                      onClick={() => void askMentor(lastQuestion, tone, true)}
                    >
                      Повторить AI
                    </button>
                  ) : null}
                </div>
              ) : null}

              <p class="d-mentor__headline">{reply.headline}</p>
              <p class="d-mentor__body">{reply.realityCheck}</p>

              {reply.warning ? (
                <p class="d-mentor__warn">{reply.warning}</p>
              ) : null}

              {reply.actions.length > 0 ? (
                <div class="d-mentor__acts">
                  {reply.actions.map((act, idx) => {
                    const added = addedTitles.includes(act.title);
                    return (
                      <div key={`${idx}_${act.title}`} class="d-mentor__act">
                        <div class="d-mentor__act-copy">
                          <span class="d-mentor__act-title">{act.title}</span>
                          <span class="d-mentor__act-meta">
                            {act.durationMin} мин · {SECTION_LABEL[act.section]}
                          </span>
                        </div>
                        <div class="d-mentor__act-btns">
                          <button
                            type="button"
                            class="d-btn d-btn--xs"
                            disabled={added}
                            onClick={() => addActionToTasks(act)}
                          >
                            {added ? 'В задачах ✓' : '+ В задачи'}
                          </button>
                          <button
                            type="button"
                            class="d-btn d-btn--acc d-btn--xs"
                            onClick={() => startActionFocus(act)}
                          >
                            Фокус {act.durationMin}м
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {reply.followUp ? <p class="d-mentor__follow">{reply.followUp}</p> : null}

              {justRemembered.length > 0 ? (
                <p class="d-mentor__saved-note">
                  Запомнено в досье: {justRemembered.join(' · ')}
                </p>
              ) : null}
            </section>

            {prevHistoryTurns.length > 0 ? (
              <details class="d-mentor__hist">
                <summary>
                  История беседы ({Math.floor(prevHistoryTurns.length / 2)} пред. обменов · сохранена)
                </summary>
                <div class="d-mentor__hist-list">
                  {prevHistoryTurns.map((item) => (
                    <div
                      key={item.id}
                      class={`d-mentor__hist-item is-${item.role}`}
                    >
                      <span>
                        {item.role === 'user'
                          ? 'Вы'
                          : item.provider || item.model
                            ? `Наставник (${formatAiSourceLabel(item.provider, item.model)})`
                            : 'Наставник'}
                        :
                      </span>{' '}
                      {item.role === 'mentor' && item.headline ? `${item.headline}. ` : ''}
                      {item.text}
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            <div class="d-mentor__prompts">
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  class="d-mentor__prompt"
                  disabled={loading}
                  onClick={() => void askMentor(p)}
                >
                  {p}
                </button>
              ))}
            </div>

            <form
              class="d-mentor__form"
              onSubmit={(e) => {
                e.preventDefault();
                void askMentor(question);
              }}
            >
              <label class="d-wk__field-lbl" for="jp28-mentor-input">
                Спросить наставника (видит цифры, память и последние {MENTOR_PROMPT_HISTORY / 2} обменов)
              </label>
              <textarea
                id="jp28-mentor-input"
                class="d-ta"
                rows={2}
                value={question}
                placeholder="Например: устал после смены, хочу забить на японский — что делать?"
                onInput={(e) => setQuestion((e.target as HTMLTextAreaElement).value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void askMentor(question);
                  }
                }}
              />
              <div class="d-mentor__form-bar">
                <span class="d-wk__hint">
                  {liveAvailable
                    ? `Модель: ${formatAiModelLabel(primaryModel) || 'прокси'} · каскад: ${providersChain || 'живой прокси'}`
                    : 'Офлайн-режим (для живого AI укажи прокси в Настройках)'}
                </span>
                <button
                  type="submit"
                  class="d-btn d-btn--acc d-btn--sm"
                  disabled={loading}
                >
                  {loading ? 'Думает…' : liveAvailable ? 'Спросить AI' : 'Получить пинок'}
                </button>
              </div>
            </form>
          </div>

          <footer class="d-modal__foot d-mentor__foot">
            {savedHistory.length > 0 ? (
              <button type="button" class="d-btn d-btn--sm" onClick={startNewDialog}>
                Новый диалог
              </button>
            ) : (
              <span />
            )}
            <button type="button" class="d-btn d-btn--sm" onClick={onClose}>
              Закрыть
            </button>
          </footer>
        </div>
      </div>
    </ModalPortal>
  );
}
