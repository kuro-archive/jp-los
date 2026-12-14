import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  checkCoachStatus,
  requestMentorCoach,
  type MentorActionItem,
  type MentorCoachResponse,
  type MentorHistoryItem,
  type MentorTone,
} from './aiClient';
import type { UiApi } from './data';
import type { DayMode } from './dayMode';
import { buildMentorContext, generateMentorNudgeOffline } from './mentorContext';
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
  const [tone, setTone] = useState<MentorTone>(defaultTone);
  const [question, setQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [engineMode, setEngineMode] = useState<'offline' | 'live'>('offline');
  const [liveAvailable, setLiveAvailable] = useState<boolean | null>(null);
  const [history, setHistory] = useState<readonly MentorHistoryItem[]>([]);
  const [addedTitles, setAddedTitles] = useState<readonly string[]>([]);
  const replyCardRef = useRef<HTMLElement | null>(null);

  const context = useMemo(
    () => buildMentorContext({ today, data: ui.data, money, dayMode, risks }),
    [today, ui.data, money, dayMode, risks],
  );

  const [reply, setReply] = useState<MentorCoachResponse>(() =>
    generateMentorNudgeOffline({
      tone: defaultTone,
      question: QUICK_PROMPTS[0]!,
      context,
    }),
  );

  useEffect(() => {
    let active = true;
    void checkCoachStatus().then((st) => {
      if (active) setLiveAvailable(st.available);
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

  const askMentor = async (
    promptText: string,
    nextTone: MentorTone = tone,
    forceStatusRecheck = false,
  ): Promise<void> => {
    const cleanQ = promptText.trim() || QUICK_PROMPTS[0]!;
    setLoading(true);
    setPendingQuestion(cleanQ);
    setLiveError(null);
    scrollReplyIntoView();

    try {
      const status =
        forceStatusRecheck || liveAvailable === null
          ? await checkCoachStatus(forceStatusRecheck)
          : { available: liveAvailable };
      if (forceStatusRecheck || liveAvailable === null) {
        setLiveAvailable(status.available);
      }

      if (status.available) {
        const res = await requestMentorCoach({
          tone: nextTone,
          question: cleanQ,
          context,
          history,
        });
        if (res.ok) {
          setReply(res.data);
          setEngineMode('live');
          setLiveAvailable(true);
          setLastQuestion(cleanQ);
          setLiveError(null);
          recordStudyActivity(ui.set, today, {
            minutes: 2,
            mode: 'focus',
            habitItems: ui.data.habitItems,
          });
          setHistory((prev) => [
            ...prev.slice(-8),
            { role: 'user', text: cleanQ },
            { role: 'mentor', text: `${res.data.headline}. ${res.data.realityCheck}` },
          ]);
          setQuestion('');
          onNotify('Ответ Наставника (AI) · +2 мин в фокус');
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
        history,
      });
      setReply(offlineRes);
      setEngineMode('offline');
      setLastQuestion(cleanQ);
      recordStudyActivity(ui.set, today, {
        minutes: 2,
        mode: 'focus',
        habitItems: ui.data.habitItems,
      });
      setHistory((prev) => [
        ...prev.slice(-8),
        { role: 'user', text: cleanQ },
        { role: 'mentor', text: `${offlineRes.headline}. ${offlineRes.realityCheck}` },
      ]);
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
      history,
    });
    setReply(localPreview);
    setEngineMode('offline');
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
  const prevHistoryTurns = history.length > 2 ? history.slice(0, -2) : [];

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
                {modeLabel} · до вылета {context.daysToFlight} дн. · рисков {context.topRisks.length} ·{' '}
                {engineMode === 'live'
                  ? 'живой Gemini'
                  : liveAvailable
                    ? 'готов живой Gemini'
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
                    Ваш вопрос · {engineMode === 'live' ? 'ответ Gemini AI' : 'офлайн-разбор'}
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
            </section>

            {prevHistoryTurns.length > 0 ? (
              <details class="d-mentor__hist">
                <summary>Предыдущие реплики беседы ({Math.floor(prevHistoryTurns.length / 2)})</summary>
                <div class="d-mentor__hist-list">
                  {prevHistoryTurns.map((item, idx) => (
                    <div
                      key={`${idx}_${item.role}`}
                      class={`d-mentor__hist-item is-${item.role}`}
                    >
                      <span>{item.role === 'user' ? 'Вы' : 'Наставник'}:</span> {item.text}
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
                Спросить наставника (видит только обезличенные цифры и риски)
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
                    ? 'Подключён сервер Gemini — ответит живой AI'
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

          <footer class="d-modal__foot">
            <button type="button" class="d-btn d-btn--sm" onClick={onClose}>
              Закрыть
            </button>
          </footer>
        </div>
      </div>
    </ModalPortal>
  );
}
