import { useEffect, useMemo, useState } from 'preact/hooks';
import { countKanjiByLevel, KANJI_COUNTS, KANJI_SEED } from '../../../data/kanji';
import { JP_LESSONS } from '../../../data/jp-curriculum';
import { notifyFocusTimerStarted } from '../ambientAudio';
import { JapaneseAiSensei } from '../AiCoachPanel';
import { CardTitle } from '../CardTitle';
import { JlptExamSimulator, JpCourseView } from '../JpAcademy';
import { KanaKanjiPractice, type PracticeRequest } from '../KanaKanjiPractice';
import { KanaTrainer } from '../KanaTrainer';
import { countKanaMastered } from '../kanaHelpers';
import { KanjiMatrix } from '../KanjiMatrix';
import {
  buildJapaneseLearningPlan,
  LearningTrackHeader,
  summarizeTodayLedger,
} from '../LearningTrackHeader';
import { JapaneseImmersionChart } from '../charts';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { DateField } from '../DateField';
import { pickCard, totalJpHours, type JpSessionType, type UiApi } from '../data';
import { addDays, formatShort } from '../dates';
import {
  computeReviewForecast7d,
  isLeechCard,
  previewFsrsIntervals,
  resolveFsrsState,
  type FsrsGrade,
} from '../fsrs';
import { useSyncToday } from '../hooks';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import { IconEdit, IconLock, IconSpeaker } from '../icons';
import { computeJpStageLocks } from '../locks';
import type { Ymd } from '../model';
import { computeJpKpiPaceHint } from '../paceHint';
import { applyPracticeStat, togglePracticeHardMap } from '../practiceEval';
import { ActivityHeatmap, CategorySplitBar, type HeatmapEntry, type SplitSegment } from '../widgets';
import {
  addCard,
  addJpMinutes,
  addJpStep,
  gradeCardSrs,
  hasJapaneseVoice,
  importJpCards,
  patchJpVocab,
  patchNow,
  recordStudyActivity,
  removeCard,
  setJpSessionType,
  speakJapaneseCard,
  toggleJpStep,
  toggleKnown,
  toggleStageOverride,
} from '../ops';

type JpTab = 'log' | 'deck' | 'kanji' | 'plan' | 'course' | 'exam' | 'ai' | 'kana';

const SESSION_TYPES: ReadonlyArray<{ readonly id: JpSessionType; readonly label: string }> = [
  { id: 'anki', label: 'Anki' },
  { id: 'grammar', label: 'Грамматика' },
  { id: 'reading', label: 'Чтение' },
  { id: 'listening', label: 'Аудирование' },
];

const SESSION_TYPE_NAMES: Readonly<Record<JpSessionType, string>> = {
  anki: 'Anki',
  grammar: 'Грамматика',
  reading: 'Чтение',
  listening: 'Аудирование',
};

export interface JapaneseScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly onGoHomeTimer: () => void;
}

export function JapaneseScreen({ today, ui, onNotify }: JapaneseScreenProps) {
  const { data, set } = ui;
  const [jpTab, setJpTab] = useState<JpTab>(() =>
    buildJapaneseLearningPlan(data, today).nextAction.targetTab,
  );
  const [logDay, setLogDay] = useSyncToday(today);
  const [activeStageId, setActiveStageId] = useState<string>(
    data.jpStages[0]?.id ?? 'jpst_01',
  );
  const [openGuideId, setOpenGuideId] = useState<string | null>('jp1_1');

  // Редактирование Anki / базовых часов
  const [editVocab, setEditVocab] = useState(false);
  const [wordsIn, setWordsIn] = useState(String(data.jpVocab.words));
  const [kanjiIn, setKanjiIn] = useState(String(data.jpVocab.kanji));
  const [baseHrsIn, setBaseHrsIn] = useState(
    String(Math.round((data.jpVocab.baseMinutes / 60) * 10) / 10),
  );

  // Добавление шага в этап
  const [showAddStep, setShowAddStep] = useState(false);
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepTag, setNewStepTag] = useState('ПРАКТИКА');
  const [newStepGuide, setNewStepGuide] = useState('');

  // Мини-колода японского
  const [flipped, setFlipped] = useState(false);
  const [audioQuiz, setAudioQuiz] = useState(false);
  const [leechesOnly, setLeechesOnly] = useState(false);
  const [showAllDeck, setShowAllDeck] = useState(false);
  const [deckFilter, setDeckFilter] = useState('');
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Матрица кандзи / Прописи 筆
  const [kanjiMode, setKanjiMode] = useState<'matrix' | 'practice'>('matrix');
  const [practiceRequest, setPracticeRequest] = useState<PracticeRequest | null>(null);

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'japanese') return;
      if (
        t.subtab === 'kana' ||
        t.subtab === 'log' ||
        t.subtab === 'course' ||
        t.subtab === 'exam' ||
        t.subtab === 'deck' ||
        t.subtab === 'kanji' ||
        t.subtab === 'plan' ||
        t.subtab === 'ai'
      ) {
        setJpTab(t.subtab);
      }
      if (t.id === 'jp_plan') {
        setJpTab('plan');
      } else if (t.id === 'jp_course') {
        setJpTab('course');
      } else if (t.id === 'jp_exam') {
        setJpTab('exam');
      } else if (t.id === 'jp_deck') {
        setJpTab('deck');
      } else if (t.id === 'jp_ai') {
        setJpTab('ai');
      } else if (t.kind === 'jp_card') {
        setJpTab('deck');
        if (t.queryText) {
          setShowAllDeck(true);
          setDeckFilter(t.queryText);
        }
      }
    };
    applyTarget(consumePendingSearchTarget('japanese'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'japanese') {
        consumePendingSearchTarget('japanese');
        applyTarget(t);
      }
    });
  }, []);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const activeType: JpSessionType = data.jpTypeLog[logDay] ?? 'anki';

  const totalHrs = useMemo(() => totalJpHours(data), [data]);

  // Темп за 14 дней
  const pace14 = useMemo(() => {
    const days: Array<{
      readonly day: Ymd;
      readonly mins: number;
      readonly type?: JpSessionType;
    }> = [];
    let activeDays = 0;
    let sumMins = 0;
    for (let i = 13; i >= 0; i--) {
      const d = addDays(today, -i);
      const mins = data.jpLog[d] ?? 0;
      const tp = data.jpTypeLog[d];
      days.push(tp !== undefined ? { day: d, mins, type: tp } : { day: d, mins });
      if (mins > 0) activeDays++;
      sumMins += mins;
    }
    return {
      days,
      activeDays,
      hours14: Math.round((sumMins / 60) * 10) / 10,
      avgMinsPerDay: Math.round(sumMins / 14),
    };
  }, [data.jpLog, data.jpTypeLog, today]);

  // Разбивка минут японского по типам (Anki / Грамматика / Чтение / Аудирование) и 12-недельная тепловая карта
  const jpAnalytics = useMemo(() => {
    const byType: Record<JpSessionType, number> = {
      anki: 0,
      grammar: 0,
      reading: 0,
      listening: 0,
    };
    const heatEntries: Record<string, HeatmapEntry> = {};

    for (const [day, mins] of Object.entries(data.jpLog)) {
      if (mins <= 0) continue;
      const tp: JpSessionType = data.jpTypeLog[day] ?? 'anki';
      byType[tp] += mins;
      heatEntries[day] = {
        value: mins,
        detail: SESSION_TYPE_NAMES[tp],
      };
    }

    const fmtMin = (m: number): string =>
      m >= 60 ? `${Math.round((m / 60) * 10) / 10} ч` : `${m} мин`;

    const splitSegments: readonly SplitSegment[] = [
      { id: 'anki', label: 'Anki', value: byType.anki, valueLabel: fmtMin(byType.anki), color: '#C89B6A' },
      { id: 'grammar', label: 'Грамматика', value: byType.grammar, valueLabel: fmtMin(byType.grammar), color: '#7DA88B' },
      { id: 'reading', label: 'Чтение', value: byType.reading, valueLabel: fmtMin(byType.reading), color: '#D4A85E' },
      { id: 'listening', label: 'Аудирование', value: byType.listening, valueLabel: fmtMin(byType.listening), color: '#8FA7B8' },
    ];

    return { heatEntries, splitSegments };
  }, [data.jpLog, data.jpTypeLog]);

  const logMinutes = (mins: number, label: string): void => {
    addJpMinutes(set, logDay, mins, activeType, data.habitItems);
    onNotify(
      `Японский ${label} (${SESSION_TYPE_NAMES[activeType]}) на ${
        logDay === today ? 'сегодня' : formatShort(logDay)
      }`,
    );
  };

  const startJpTimer = (mins: number): void => {
    const totalMs = mins * 60_000;
    patchNow(set, { timer: { endsAt: Date.now() + totalMs, totalMs, mode: 'jp' } });
    notifyFocusTimerStarted();
    onNotify(`Таймер Японского на ${mins} мин запущен (виден в панели сверху)`);
  };

  const saveVocab = (e: Event): void => {
    e.preventDefault();
    patchJpVocab(set, {
      words: Math.max(0, Math.round(Number(wordsIn) || 0)),
      kanji: Math.max(0, Math.round(Number(kanjiIn) || 0)),
      baseMinutes: Math.max(0, Math.round((Number(baseHrsIn.replace(',', '.')) || 0) * 60)),
    });
    setEditVocab(false);
    onNotify('Счётчики Anki и часов обновлены');
  };

  const currentStage =
    data.jpStages.find((s) => s.id === activeStageId) ?? data.jpStages[0] ?? null;

  const jpLocks = useMemo(
    () => computeJpStageLocks(data.jpStages, data),
    [data.jpStages, data.unlockedStages, data.milestones],
  );
  const currentJpLock = currentStage ? jpLocks[currentStage.id] : undefined;
  const isCurrentJpLocked = Boolean(currentJpLock?.locked);

  const jpCards = useMemo(() => data.cards.filter((c) => c.deck === 'jp'), [data.cards]);
  const jpKnown = jpCards.filter((c) => c.known).length;
  const jpLeechCount = useMemo(() => jpCards.filter((c) => isLeechCard(c)).length, [jpCards]);
  const jpForecast7d = useMemo(() => computeReviewForecast7d(jpCards, today), [jpCards, today]);
  const jpDeckPool = useMemo(
    () => (leechesOnly ? jpCards.filter((c) => isLeechCard(c)) : jpCards),
    [jpCards, leechesOnly],
  );
  const activeCard = useMemo(() => pickCard(jpDeckPool, today), [jpDeckPool, today]);
  const activeIntervals = useMemo(
    () => (activeCard ? previewFsrsIntervals(activeCard, today) : null),
    [activeCard, today],
  );
  const activeFsrs = useMemo(
    () => (activeCard ? resolveFsrsState(activeCard, today) : null),
    [activeCard, today],
  );

  useEffect(() => {
    if (jpTab === 'deck' && audioQuiz && !flipped && activeCard !== null) {
      speakJapaneseCard(activeCard.front, activeCard.back);
    }
  }, [jpTab, audioQuiz, flipped, activeCard?.id]);

  // Горячие клавиши на вкладке «Колода и Аудио»: Space — перевернуть, 1/2/3/4 — FSRS, R — озвучить
  useEffect(() => {
    if (jpTab !== 'deck' || activeCard === null) return undefined;
    const grade = (g: FsrsGrade): void => {
      gradeCardSrs(set, activeCard.id, g, today, data.habitItems);
      setFlipped(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]') !== null) return;
      if (e.code === 'Space') {
        if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return;
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        speakJapaneseCard(activeCard.front, activeCard.back);
      } else if (flipped && e.key === '1') {
        e.preventDefault();
        grade('again');
      } else if (flipped && e.key === '2') {
        e.preventDefault();
        grade('hard');
      } else if (flipped && e.key === '3') {
        e.preventDefault();
        grade('good');
      } else if (flipped && e.key === '4') {
        e.preventDefault();
        grade('easy');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [jpTab, activeCard, flipped, today, data.habitItems, set]);

  const submitCard = (e: Event): void => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    addCard(set, 'jp', front, back);
    setFront('');
    setBack('');
    onNotify('Карточка добавлена в мини-колоду 日本語');
  };

  const submitBulkImport = (e: Event): void => {
    e.preventDefault();
    const added = importJpCards(set, bulkText);
    if (added > 0) {
      setBulkText('');
      setShowBulkImport(false);
      onNotify(`Импортировано карточек: ${added}`);
    } else {
      onNotify('Поддерживается экспорт Anki (.tsv / .txt через Tab) и строки: слово | чтение · перевод');
    }
  };

  const handleJpAnkiFile = async (file: File): Promise<void> => {
    try {
      const raw = await file.text();
      const added = importJpCards(set, raw);
      if (added > 0) {
        setShowBulkImport(false);
        onNotify(`Из файла Anki (${file.name}) добавлено карточек: ${added}`);
      } else {
        onNotify('В файле не найдено новых карточек (проверьте разделитель Tab или |)');
      }
    } catch (err: unknown) {
      onNotify(`Не удалось прочитать файл: ${String(err)}`);
    }
  };

  const submitStep = (e: Event): void => {
    e.preventDefault();
    if (!currentStage || !newStepTitle.trim()) return;
    addJpStep(set, currentStage.id, newStepTitle, newStepTag, 30, newStepGuide);
    setNewStepTitle('');
    setNewStepGuide('');
    setShowAddStep(false);
    onNotify('Шаг добавлен в маршрут японского');
  };

  const n5Pct = Math.min(100, Math.round((totalHrs / 325) * 100));
  const n4Pct = Math.min(100, Math.round((totalHrs / 600) * 100));
  const n3Pct = Math.min(100, Math.round((totalHrs / 950) * 100));
  const stageDoneCount = currentStage ? currentStage.steps.filter((s) => s.done).length : 0;
  const stagePct =
    currentStage && currentStage.steps.length > 0
      ? Math.round((stageDoneCount / currentStage.steps.length) * 100)
      : 0;

  const kanjiSummary = useMemo(
    () => countKanjiByLevel(data.kanjiStatus),
    [data.kanjiStatus],
  );
  const kanaSummary = useMemo(
    () => countKanaMastered(data.practiceStats),
    [data.practiceStats],
  );
  const allJpStepsTotal = useMemo(
    () => data.jpStages.reduce((acc, s) => acc + s.steps.length, 0),
    [data.jpStages],
  );
  const allJpStepsDone = useMemo(
    () => data.jpStages.reduce((acc, s) => acc + s.steps.filter((st) => st.done).length, 0),
    [data.jpStages],
  );
  const jpLessonsDone = useMemo(
    () => JP_LESSONS.filter((l) => Boolean(data.lessonProgress[l.id])).length,
    [data.lessonProgress],
  );
  const jpPlan = useMemo(() => buildJapaneseLearningPlan(data, today), [data, today]);
  const jpTodayLedger = useMemo(
    () => summarizeTodayLedger(data, today, 'jp'),
    [data, today],
  );

  return (
    <div class="d-stack">
      <LearningTrackHeader
        trackTitle="Порядок обучения · Японский"
        trackMark="道"
        mode="jp"
        activeTab={jpTab}
        plan={jpPlan}
        ledger={jpTodayLedger}
        statusAside={`${totalHrs} ч / 950 ч`}
        onSelectTab={(nextTab) => setJpTab(nextTab)}
        onRunNextStep={(action) => {
          setJpTab(action.targetTab);
          if (action.openPractice) {
            setKanjiMode('practice');
          }
        }}
      />

      {/* Компактные вкладки раздела в порядке прохождения */}
      <div class="d-subtabs" role="tablist" aria-label="Разделы Японского">
        <button
          type="button"
          class={jpTab === 'kana' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('kana')}
        >
          1. Азбука あ/ア ({kanaSummary.total}/{kanaSummary.totalBasic})
        </button>
        <button
          type="button"
          class={jpTab === 'course' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('course')}
        >
          2. Курс N5–N3 教 ({jpLessonsDone}/{JP_LESSONS.length})
        </button>
        <button
          type="button"
          class={jpTab === 'deck' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('deck')}
        >
          3. Колода FSRS ({jpKnown}/{jpCards.length})
        </button>
        <button
          type="button"
          class={jpTab === 'kanji' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('kanji')}
        >
          4. Кандзи и Прописи 漢 ({kanjiSummary.totalKnown}/{KANJI_COUNTS.total})
        </button>
        <button
          type="button"
          class={jpTab === 'exam' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('exam')}
        >
          5. Экзамен JLPT 試
        </button>
        <button
          type="button"
          class={jpTab === 'ai' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('ai')}
        >
          Сэнсэй 話
        </button>
        <button
          type="button"
          class={jpTab === 'plan' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('plan')}
        >
          Маршрут 道 ({allJpStepsDone}/{allJpStepsTotal})
        </button>
        <button
          type="button"
          class={jpTab === 'log' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setJpTab('log')}
        >
          Лог и Темп ({totalHrs} ч)
        </button>
      </div>

      {/* Верхняя полоса KPI японского */}
      <div class="d-kpi-grid">
        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Накоплено часов</span>
            <span class="d-kpi__tag d-num">{n3Pct}% к N3</span>
          </div>
          <div class="d-kpi__val d-num is-acc">{totalHrs} ч</div>
          <div class="d-kpi__sub d-num">Цель до вылета: 950 ч</div>
          <div class="d-thin-bar" aria-hidden="true">
            <span class="d-thin-bar__fill" style={{ width: `${n3Pct}%` }} />
          </div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Темп за 14 дней</span>
            <span class="d-kpi__tag d-num">{pace14.activeDays}/14 дн.</span>
          </div>
          <div class="d-kpi__val d-num is-pos">{pace14.hours14} ч</div>
          <div class="d-kpi__sub d-num">
            {computeJpKpiPaceHint({
              today,
              totalHours: totalHrs,
              avgMinsPerDay14: pace14.avgMinsPerDay,
            })}
          </div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Слова Anki (Kaishi)</span>
            <button
              type="button"
              class="d-link-btn d-num"
              onClick={() => patchJpVocab(set, { words: data.jpVocab.words + 10 })}
            >
              +10 слов
            </button>
          </div>
          <div class="d-kpi__val d-num">{data.jpVocab.words}</div>
          <div class="d-kpi__sub d-num">Ориентир N4: 1 500 · N3: 3 500</div>
        </section>

        <section class="d-card d-kpi">
          <div class="d-kpi__top">
            <span class="d-kpi__label">Кандзи 漢字</span>
            <button
              type="button"
              class="d-link-btn d-num"
              onClick={() => patchJpVocab(set, { kanji: data.jpVocab.kanji + 5 })}
            >
              +5 кандзи
            </button>
          </div>
          <div class="d-kpi__val d-num">{data.jpVocab.kanji}</div>
          <div class="d-kpi__sub d-num">
            в матрице: {kanjiSummary.totalKnown}/{KANJI_COUNTS.total} · N5 {kanjiSummary.byLevel.N5.known}/{KANJI_COUNTS.N5} · N4 {kanjiSummary.byLevel.N4.known}/{KANJI_COUNTS.N4} · N3 {kanjiSummary.byLevel.N3.known}/{KANJI_COUNTS.N3}
          </div>
        </section>
      </div>

      {jpTab === 'kana' ? (
        <KanaTrainer
          key="jp-kana"
          practiceStats={data.practiceStats}
          onRecordPractice={(char, passed, score) => {
            set('practiceStats', (prev) => applyPracticeStat(prev, char, passed, score));
          }}
          onPracticeWrite={(script, char) => {
            setPracticeRequest((prev) => ({
              char,
              script,
              nonce: (prev?.nonce ?? 0) + 1,
            }));
            setKanjiMode('practice');
            setJpTab('kanji');
          }}
          onStudyCredit={(mins) => {
            recordStudyActivity(set, today, {
              minutes: mins,
              mode: 'jp',
              jpSessionType: 'reading',
              coreHabit: 'jp',
              habitItems: data.habitItems,
              source: 'kana',
              label: 'Тренажёр Азбуки',
            });
            onNotify(`Тренажёр Азбуки · +${mins} мин в JP и фокус`);
          }}
          onOpenCourse={() => setJpTab('course')}
          onNotify={onNotify}
        />
      ) : null}

      {jpTab === 'log' ? (
        <div class="d-stack" key="jp-log">
          {/* Полноширинная кривая погружения Факт vs План до 950 ч (JLPT N3) */}
          <JapaneseImmersionChart
            today={today}
            jpLog={data.jpLog}
            baseMinutes={data.jpVocab.baseMinutes}
            avgMinsPerDay14={pace14.avgMinsPerDay}
          />
          <div class="d-screen__grid">
          <section class="d-card d-jp-log-card">
            <CardTitle
              mark="時"
              text="Записать занятие и таймер"
              aside={`на дату: ${(data.jpLog[logDay] ?? 0)} мин`}
            />
            <div class="d-field">
              <span class="d-field__label">Дата занятия</span>
              <DateField
                value={logDay}
                today={today}
                max={today}
                quickYesterday
                onChange={(v) => {
                  if (v !== '') setLogDay(v);
                }}
              />
            </div>

            <div class="d-field">
              <span class="d-field__label">Тип сессии</span>
              <div class="d-strip">
                {SESSION_TYPES.map((tp) => (
                  <button
                    type="button"
                    key={tp.id}
                    class={activeType === tp.id ? 'd-cat is-on' : 'd-cat'}
                    aria-pressed={activeType === tp.id}
                    onClick={() => setJpSessionType(set, logDay, tp.id)}
                  >
                    {tp.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="d-chips d-chips--4">
              <button
                type="button"
                class="d-btn d-btn--plus"
                onClick={() => logMinutes(30, '+30 мин')}
              >
                +30м
              </button>
              <button
                type="button"
                class="d-btn d-btn--plus"
                onClick={() => logMinutes(45, '+45 мин')}
              >
                +45м
              </button>
              <button
                type="button"
                class="d-btn d-btn--plus"
                onClick={() => logMinutes(60, '+1 ч')}
              >
                +1ч
              </button>
              <button
                type="button"
                class="d-btn d-btn--plus"
                onClick={() => logMinutes(90, '+1.5 ч')}
              >
                +1.5ч
              </button>
            </div>

            <div class="d-row-between d-mt-12">
              <span class="d-muted-sm">Запустить живой таймер на главной:</span>
              <div class="d-row-end">
                {(data.jpLog[logDay] ?? 0) > 0 ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => logMinutes(-15, '−15 мин')}
                  >
                    −15м
                  </button>
                ) : null}
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => startJpTimer(25)}
                >
                  ▶ 25м
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--primary"
                  onClick={() => startJpTimer(45)}
                >
                  ▶ 45м JP
                </button>
              </div>
            </div>

            {/* Полоска 14 дней с 4 уровнями интенсивности */}
            <div class="d-pace-strip d-mt-12" aria-label="Активность за 14 дней">
              {pace14.days.map((d) => {
                const lvlClass =
                  d.mins > 60
                    ? 'd-pace-cell is-lv3'
                    : d.mins >= 30
                      ? 'd-pace-cell is-lv2'
                      : d.mins > 0
                        ? 'd-pace-cell is-lv1'
                        : 'd-pace-cell';
                const tpText = d.type ? ` · ${SESSION_TYPE_NAMES[d.type]}` : '';
                return (
                  <div
                    key={d.day}
                    class={lvlClass}
                    title={`${formatShort(d.day)}: ${d.mins} мин${tpText}`}
                  >
                    <span class="d-num">{Number(d.day.slice(8))}</span>
                  </div>
                );
              })}
            </div>
            <div class="d-pace-legend d-num">
              <span>0м</span>
              <span>&lt;30м</span>
              <span>30–60м</span>
              <span>&gt;60м</span>
            </div>

            {/* 12-недельная тепловая карта активности японского (в стиле GitHub) */}
            <div class="d-mt-12">
              <ActivityHeatmap
                today={today}
                entries={jpAnalytics.heatEntries}
                weeks={12}
                unit="мин"
                thresholds={[15, 45, 75]}
                caption="Погружение за 12 недель"
              />
            </div>

            {/* Сегментированная разбивка минут по 4 типам занятий */}
            <div class="d-mt-12">
              <div class="d-muted-sm d-mb-6">Разбивка времени по типам практики</div>
              <CategorySplitBar
                segments={jpAnalytics.splitSegments}
                emptyText="Отметьте первую сессию (+30м / +45м), чтобы увидеть баланс Anki · Грамматики · Чтения · Аудирования"
              />
            </div>
          </section>

          <section class="d-card">
            <CardTitle mark="級" text="Шкалы JLPT N5 / N4 / N3 и Anki" />
            <div class="d-stack-sm">
              <div>
                <div class="d-limit__head">
                  <span>JLPT N5 (04.07.2027 · ДВФУ)</span>
                  <span class="d-num">{totalHrs} / 325 ч ({n5Pct}%)</span>
                </div>
                <div class="d-limit__bar">
                  <span class="d-limit__fill" style={{ width: `${n5Pct}%` }} />
                </div>
              </div>
              <div>
                <div class="d-limit__head">
                  <span>JLPT N4 (05.12.2027 · ключ к CoE)</span>
                  <span class="d-num">{totalHrs} / 600 ч ({n4Pct}%)</span>
                </div>
                <div class="d-limit__bar">
                  <span class="d-limit__fill" style={{ width: `${n4Pct}%` }} />
                </div>
              </div>
              <div>
                <div class="d-limit__head">
                  <span>JLPT N3 (02.07.2028 · цель до вылета)</span>
                  <span class="d-num">{totalHrs} / 950 ч ({n3Pct}%)</span>
                </div>
                <div class="d-limit__bar">
                  <span class="d-limit__fill" style={{ width: `${n3Pct}%` }} />
                </div>
              </div>
            </div>

            <div class="d-row-between d-mt-12">
              <div class="d-cats">
                <button
                  type="button"
                  class="d-btn d-btn--sm d-num"
                  onClick={() => patchJpVocab(set, { words: data.jpVocab.words + 10 })}
                >
                  +10 слов
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-num"
                  onClick={() => patchJpVocab(set, { kanji: data.jpVocab.kanji + 5 })}
                >
                  +5 кандзи
                </button>
              </div>
              <button
                type="button"
                class="d-link-btn d-link-btn--ico"
                onClick={() => {
                  setWordsIn(String(data.jpVocab.words));
                  setKanjiIn(String(data.jpVocab.kanji));
                  setBaseHrsIn(String(Math.round((data.jpVocab.baseMinutes / 60) * 10) / 10));
                  setEditVocab((v) => !v);
                }}
              >
                <span>Точная сверка</span>
                <IconEdit size={12} />
              </button>
            </div>

            {editVocab ? (
              <form class="d-form d-form--col d-mt-12" onSubmit={saveVocab}>
                <div class="d-grid-3">
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Слова Anki</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="number"
                      min={0}
                      value={wordsIn}
                      onInput={(e) => setWordsIn(e.currentTarget.value)}
                    />
                  </label>
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">Кандзи</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="number"
                      min={0}
                      value={kanjiIn}
                      onInput={(e) => setKanjiIn(e.currentTarget.value)}
                    />
                  </label>
                  <label class="d-field d-mb-0">
                    <span class="d-field__label">База ч (до лога)</span>
                    <input
                      class="d-input d-input--compact d-num"
                      type="text"
                      value={baseHrsIn}
                      onInput={(e) => setBaseHrsIn(e.currentTarget.value)}
                    />
                  </label>
                </div>
                <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                  Сохранить счётчики
                </button>
              </form>
            ) : null}
          </section>
          </div>
        </div>
      ) : null}

      {jpTab === 'deck' ? (
        <div class="d-stack" key="jp-deck">
          {kanaSummary.hiragana < kanaSummary.hiraganaTotal ? (
            <div class="d-kana-nudge">
              <div class="d-kana-nudge__copy">
                <strong>Начинаешь с нуля? Сначала освой Хирагану и Катакану</strong>
                <span class="d-muted-sm d-num">
                  В колоде сразу слова и кандзи — после азбуки ({kanaSummary.hiragana}/{kanaSummary.hiraganaTotal} хираганы) они читаются естественно.
                </span>
              </div>
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--primary"
                onClick={() => setJpTab('kana')}
              >
                Открыть Азбуку あ/ア →
              </button>
            </div>
          ) : null}
        <div class="d-screen__grid">
          {/* Левая колонка: тренажёр SRS, аудио-квиз и быстрое добавление */}
          <section class="d-card">
            <div class="d-row-between d-mb-12">
              <CardTitle
                mark="詞"
                text="Мини-колода 日本語 (FSRS)"
                aside={`${jpKnown}/${jpCards.length} выучено · Space · 1–4 · R`}
                extra="d-mb-0"
              />
              <div class="d-row-gap-6">
                <button
                  type="button"
                  class={leechesOnly ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                  aria-pressed={leechesOnly}
                  title="Только хрупкие карточки с частыми ошибками"
                  onClick={() => {
                    setLeechesOnly((v) => !v);
                    setFlipped(false);
                  }}
                >
                  Хрупкие ({jpLeechCount})
                </button>
                {activeCard ? (
                  <>
                    <button
                      type="button"
                      class={audioQuiz ? 'd-chip d-chip--sm is-on' : 'd-chip d-chip--sm'}
                      aria-pressed={audioQuiz}
                      title="Услышь и угадай: скрывает написание до переворота карточки"
                      onClick={() => {
                        const next = !audioQuiz;
                        if (next && !hasJapaneseVoice()) {
                          onNotify('В браузере не найден голос ja-JP — проверьте системные языки озвучки');
                        }
                        setAudioQuiz(next);
                        setFlipped(false);
                        if (next) speakJapaneseCard(activeCard.front, activeCard.back);
                      }}
                    >
                      Аудио-квиз
                    </button>
                    <button
                      type="button"
                      class="d-icon-btn"
                      aria-label="Озвучить по-японски"
                      title="Озвучить слово (ja-JP · клавиша R)"
                      onClick={() => {
                        if (!speakJapaneseCard(activeCard.front, activeCard.back)) {
                          onNotify('Синтез речи ja-JP недоступен в этом браузере');
                        }
                      }}
                    >
                      <IconSpeaker size={15} />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
            {activeCard ? (
              <>
                <div class="d-flip-scene d-trainer-scene">
                  <button
                    type="button"
                    class={flipped ? 'd-flip-card is-flipped' : 'd-flip-card'}
                    onClick={() => setFlipped((v) => !v)}
                  >
                    <span class="d-flip-face d-flip-face--front">
                      <span class="d-trainer-card__side">
                        {audioQuiz ? 'УСЛЫШЬ И УГАДАЙ' : 'ЗНАК / СЛОВО'}
                        {activeFsrs ? (
                          <span class="d-num">
                            {' '}· S={activeFsrs.stability.toFixed(1)}д
                          </span>
                        ) : null}
                        {(activeCard.nextReviewAt ?? activeCard.due) ? (
                          <span class="d-num">
                            {' '}· след. {formatShort((activeCard.nextReviewAt ?? activeCard.due)!)}
                          </span>
                        ) : null}
                      </span>
                      {audioQuiz ? (
                        <span class="d-audio-quiz-face">
                          <span class="d-audio-quiz-face__mark" aria-hidden="true">聞</span>
                          <span class="d-muted-sm">
                            Прослушай (кнопка звука выше) и нажми, чтобы проверить кандзи
                          </span>
                        </span>
                      ) : (
                        <span
                          class={
                            activeCard.front.length <= 4
                              ? 'd-trainer-card__kanji'
                              : 'd-trainer-card__body'
                          }
                        >
                          {activeCard.front}
                        </span>
                      )}
                    </span>
                    <span class="d-flip-face d-flip-face--back">
                      <span class="d-trainer-card__side">ЧТЕНИЕ И ПЕРЕВОД</span>
                      {audioQuiz ? (
                        <span class="d-trainer-card__kanji">{activeCard.front}</span>
                      ) : null}
                      <span class="d-trainer-card__body">{activeCard.back}</span>
                    </span>
                  </button>
                </div>
                {flipped && activeIntervals ? (
                  <div class="d-fsrs-bar d-mt-10" role="group" aria-label="Оценка FSRS">
                    {activeIntervals.map((btn) => (
                      <button
                        key={btn.grade}
                        type="button"
                        class={`d-btn d-btn--sm d-fsrs-btn is-${btn.grade}`}
                        onClick={() => {
                          gradeCardSrs(set, activeCard.id, btn.grade, today, data.habitItems);
                          setFlipped(false);
                        }}
                      >
                        <span>
                          {btn.keyHint} · {btn.label}
                        </span>
                        <small class="d-num">{btn.intervalLabel}</small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p class="d-flash__tip">Нажми на карточку (или Space), чтобы открыть чтение и оценить по FSRS (1–4)</p>
                )}

                <div class="d-fsrs-forecast d-mt-12" aria-label="Прогноз повторений FSRS на 7 дней">
                  <span class="d-fsrs-forecast__lbl">Прогноз повторений (7д):</span>
                  <div class="d-fsrs-forecast__bars">
                    {jpForecast7d.map((pt) => (
                      <div
                        key={pt.iso}
                        class={pt.offset === 0 ? 'd-fsrs-forecast__cell is-today' : 'd-fsrs-forecast__cell'}
                        title={`${formatShort(pt.iso)}: ${pt.count} карт`}
                      >
                        <strong class="d-num">{pt.count}</strong>
                        <span class="d-num">{pt.offset === 0 ? 'сег' : pt.iso.slice(8)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div class="d-empty-state">
                <p class="d-empty">
                  {leechesOnly
                    ? 'Хрупких карточек 日本語 нет — отличная стабильность!'
                    : 'Колода пока пуста. Добавь первое слово ниже.'}
                </p>
                {leechesOnly ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-mt-10"
                    onClick={() => setLeechesOnly(false)}
                  >
                    Вернуться ко всей колоде
                  </button>
                ) : null}
              </div>
            )}

            <form class="d-form d-jp-add-form d-mt-12" onSubmit={submitCard}>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Слово: 電車"
                value={front}
                onInput={(e) => setFront(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Чтение: でんしゃ · поезд"
                value={back}
                onInput={(e) => setBack(e.currentTarget.value)}
              />
              <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                +
              </button>
            </form>
          </section>

          {/* Правая колонка: Колода и импорт Anki */}
          <section class="d-card">
            <div class="d-row-between d-mb-10">
              <CardTitle
                mark="籍"
                text="Колода и импорт Anki"
                aside={`${jpCards.length} шт.`}
                extra="d-mb-0"
              />
              <div class="d-row-gap-6">
                <button
                  type="button"
                  class={showBulkImport ? 'd-btn d-btn--sm is-on' : 'd-btn d-btn--sm'}
                  aria-expanded={showBulkImport}
                  onClick={() => setShowBulkImport((v) => !v)}
                >
                  {showBulkImport ? 'Закрыть импорт' : 'Импорт Anki'}
                </button>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  aria-expanded={showAllDeck || deckFilter.trim() !== ''}
                  onClick={() => setShowAllDeck((v) => !v)}
                >
                  {showAllDeck || deckFilter.trim() !== ''
                    ? 'Скрыть список ▲'
                    : `Список (${jpCards.length}) ▼`}
                </button>
              </div>
            </div>

            {showBulkImport ? (
              <form class="d-form d-form--col d-mb-12" onSubmit={submitBulkImport}>
                <p class="d-muted-sm">
                  Загрузите текстовый экспорт из Anki (`.txt` / `.tsv`, разделитель `Tab` или `|`, комментарии `#separator:tab` и HTML очищаются автоматически) или вставьте строки вручную.
                </p>
                <textarea
                  class="d-textarea"
                  rows={4}
                  placeholder={`Формат Anki (Tab) или через | :\n電車\tでんしゃ · поезд\n静か | しずか · тихий`}
                  value={bulkText}
                  onInput={(e) => setBulkText(e.currentTarget.value)}
                />
                <div class="d-row-between">
                  <label class="d-btn d-btn--sm">
                    Файл Anki (.tsv / .txt)
                    <input
                      type="file"
                      accept=".tsv,.txt,text/tab-separated-values,text/plain"
                      hidden
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const file = input.files?.[0];
                        input.value = '';
                        if (file !== undefined) void handleJpAnkiFile(file);
                      }}
                    />
                  </label>
                  <div class="d-row-gap-6">
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setShowBulkImport(false)}
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      class="d-btn d-btn--sm d-btn--primary"
                      disabled={bulkText.trim() === ''}
                    >
                      Импортировать
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            <input
              class="d-input d-input--compact d-mb-10"
              type="search"
              placeholder="Фильтр по колоде 日本語…"
              value={deckFilter}
              onInput={(e) => setDeckFilter(e.currentTarget.value)}
            />

            {showAllDeck || deckFilter.trim() !== '' ? (
              <ul class="d-list d-scroll-list">
                {jpCards
                  .filter((c) => {
                    const q = deckFilter.trim().toLowerCase();
                    return (
                      q === '' ||
                      c.front.toLowerCase().includes(q) ||
                      c.back.toLowerCase().includes(q)
                    );
                  })
                  .map((c) => (
                    <li key={c.id} class="d-list__row d-list__row--top">
                      <label class="d-task__main">
                        <input
                          type="checkbox"
                          class="d-checkbox"
                          checked={c.known}
                          onChange={() => toggleKnown(set, c.id)}
                        />
                        <span class="d-task__text">
                          <span class="d-task__label">{c.front}</span>
                          <span class="d-task__due">
                            {c.back}
                            {(c.nextReviewAt ?? c.due)
                              ? ` · повтор ${formatShort((c.nextReviewAt ?? c.due)!)}`
                              : ''}
                          </span>
                        </span>
                      </label>
                      <div class="d-row-gap-6">
                        <button
                          type="button"
                          class="d-icon-btn"
                          aria-label={`Озвучить ${c.front}`}
                          onClick={() => speakJapaneseCard(c.front, c.back)}
                        >
                          <IconSpeaker size={14} />
                        </button>
                        <ConfirmDeleteBtn
                          iconOnly
                          ariaLabel="Удалить карточку"
                          onConfirm={() => removeCard(set, c.id)}
                        />
                      </div>
                    </li>
                  ))}
              </ul>
            ) : (
              <div class="d-spoiler-guard">
                <p class="d-empty">
                  Список карточек свёрнут во время тренировки, чтобы не подглядывать чтение. Введите запрос в фильтр или раскройте всю колоду.
                </p>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-mt-10"
                  onClick={() => setShowAllDeck(true)}
                >
                  Показать всю колоду ({jpCards.length})
                </button>
              </div>
            )}
          </section>
        </div>
        </div>
      ) : null}

      {jpTab === 'plan' ? (
        <div class="d-stack" key="jp-plan">
          <section class="d-card">
            <CardTitle
              mark="道"
              text={`Маршрут 0 → N5 → N4 → N3 (${data.jpStages.length} этапов, ${data.jpStages.reduce((acc, s) => acc + s.steps.length, 0)} шагов)`}
            />
            <div class="d-strip d-strip--wrap-desktop d-mb-12" role="tablist">
              {data.jpStages.map((st, idx) => {
                const doneCnt = st.steps.filter((s) => s.done).length;
                const stPct =
                  st.steps.length > 0 ? Math.round((doneCnt / st.steps.length) * 100) : 0;
                const lockInfo = jpLocks[st.id];
                const locked = Boolean(lockInfo?.locked);
                const isActive = st.id === currentStage?.id;
                const cls = [
                  'd-cat',
                  'd-cat--stage',
                  isActive ? 'is-on' : '',
                  locked ? 'is-locked' : idx > 0 ? 'is-unlocked' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    type="button"
                    key={st.id}
                    class={cls}
                    title={lockInfo?.conditionTitle}
                    onClick={() => setActiveStageId(st.id)}
                  >
                    <span class="d-inline-ico-head">
                      {locked ? <IconLock size={12} className="d-ico-inline" /> : null}
                      <span>
                        {st.code} · {st.short} ({doneCnt}/{st.steps.length})
                      </span>
                      {locked && lockInfo ? (
                        <span class="d-stage-chip-pct d-num">{lockInfo.progressPct}%</span>
                      ) : null}
                    </span>
                    <span class="d-stage-chip-bar" aria-hidden="true">
                      <span
                        class={stPct >= 100 && st.steps.length > 0 ? 'is-done' : ''}
                        style={{ width: `${stPct}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>

            {currentStage ? (
              <div>
                <div
                  class={
                    isCurrentJpLocked
                      ? 'd-stage-head d-stage-head--locked'
                      : currentStage.code !== '01'
                        ? 'd-stage-head d-stage-head--open'
                        : 'd-stage-head'
                  }
                >
                  <div class="d-row-between">
                    <strong class="d-serif-sub d-inline-ico-head">
                      {isCurrentJpLocked ? <IconLock size={14} className="d-ico-inline" /> : null}
                      <span>
                        Этап {currentStage.code} · {currentStage.title}
                      </span>
                    </strong>
                    <div class="d-row-gap-6">
                      {!isCurrentJpLocked && currentStage.code !== '01' ? (
                        <span class="d-stage-open-pill">
                          {currentJpLock?.manualOverride ? 'Открыто досрочно' : 'Открыто'}
                        </span>
                      ) : null}
                      {!isCurrentJpLocked && currentJpLock?.manualOverride ? (
                        <button
                          type="button"
                          class="d-link-btn"
                          onClick={() => {
                            toggleStageOverride(set, currentJpLock.key);
                            onNotify(`Этап ${currentStage.short} возвращён под авто-условие`);
                          }}
                        >
                          Вернуть замок
                        </button>
                      ) : null}
                      <span class="d-muted-sm d-num">
                        {currentStage.date} · цель {currentStage.targetHours} ч
                      </span>
                    </div>
                  </div>
                  <p class="d-empty d-mt-6">{currentStage.summary}</p>
                  <div class="d-thin-bar" aria-hidden="true">
                    <span
                      class={stagePct >= 100 ? 'd-thin-bar__fill is-done' : 'd-thin-bar__fill'}
                      style={{ width: `${stagePct}%` }}
                    />
                  </div>
                </div>

                {isCurrentJpLocked && currentJpLock ? (
                  <div class="d-stage-lock-box d-mt-10">
                    <div class="d-stage-lock-box__head">
                      <span class="d-stage-lock-box__icon" aria-hidden="true">
                        <IconLock size={16} />
                      </span>
                      <div class="d-stage-lock-box__copy">
                        <strong class="d-stage-lock-box__title">
                          Рубеж «{currentStage.short}» закрыт до закрепления базы
                        </strong>
                        <p class="d-stage-lock-box__desc">{currentJpLock.conditionTitle}</p>
                      </div>
                    </div>

                    <div class="d-stage-lock-box__meter">
                      <div class="d-limit__head">
                        <span>{currentJpLock.conditionProgressLabel}</span>
                        <span class="d-num is-acc">{currentJpLock.progressPct}%</span>
                      </div>
                      <div class="d-limit__bar">
                        <span
                          class="d-limit__fill"
                          style={{ width: `${currentJpLock.progressPct}%` }}
                        />
                      </div>
                    </div>

                    {currentJpLock.requirements && currentJpLock.requirements.length > 0 ? (
                      <ul class="d-lock-reqs" aria-label="Условия разблокировки этапа">
                        {currentJpLock.requirements.map((req) => (
                          <li
                            key={req.label}
                            class={req.met ? 'd-lock-req d-lock-req--met' : 'd-lock-req'}
                          >
                            <span class="d-lock-req__mark" aria-hidden="true">
                              {req.met ? '✓' : '○'}
                            </span>
                            <span class="d-lock-req__label">{req.label}</span>
                            <span class="d-lock-req__detail d-num">{req.detail}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <div class="d-stage-lock-preview" aria-hidden="true">
                      {currentStage.steps.slice(0, 3).map((step) => (
                        <div key={step.id} class="d-stage-lock-preview__row">
                          <span class="d-tag">{step.tag}</span>
                          <span>{step.title}</span>
                        </div>
                      ))}
                    </div>

                    <div class="d-row-between d-mt-12">
                      <span class="d-muted-sm">
                        В этапе {currentStage.steps.length} шагов · не перескакивай уровни без фундамента
                      </span>
                      <button
                        type="button"
                        class="d-btn d-btn--sm"
                        onClick={() => {
                          toggleStageOverride(set, currentJpLock.key);
                          onNotify(`Этап ${currentStage.short} открыт досрочно`);
                        }}
                      >
                        Открыть досрочно
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <ul class="d-list d-mt-10">
                      {currentStage.steps.map((step) => {
                        const expanded = openGuideId === step.id;
                        return (
                          <li key={step.id} class="d-step-block">
                            <div class={step.done ? 'd-task is-done' : 'd-task'}>
                              <label class="d-task__main">
                                <input
                                  type="checkbox"
                                  class="d-checkbox"
                                  checked={step.done}
                                  onChange={() => toggleJpStep(set, currentStage.id, step.id, today)}
                                />
                                <span class="d-task__text">
                                  <span class="d-task__label">
                                    <span class="d-tag d-mr-6">{step.tag}</span>
                                    {step.title}
                                  </span>
                                  <span class="d-task__due d-num">
                                    ~{step.mins} мин{step.mobile ? ' · можно с телефона' : ''}
                                  </span>
                                </span>
                              </label>
                              {step.guide || (step.links && step.links.length > 0) ? (
                                <button
                                  type="button"
                                  class="d-btn d-btn--sm"
                                  onClick={() => setOpenGuideId(expanded ? null : step.id)}
                                >
                                  {expanded ? 'Скрыть' : 'Гайд'}
                                </button>
                              ) : null}
                            </div>

                            {expanded ? (
                              <div class="d-guide-wrap">
                                {step.links && step.links.length > 0 ? (
                                  <div class="d-cats d-mb-8">
                                    {step.links.map((lnk) => (
                                      <a
                                        key={lnk.url}
                                        href={lnk.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="d-btn d-btn--sm d-btn--plus"
                                      >
                                        {lnk.label}
                                      </a>
                                    ))}
                                  </div>
                                ) : null}
                                {step.guide ? <pre class="d-guide-box">{step.guide}</pre> : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>

                    {showAddStep ? (
                      <form class="d-form d-form--col d-mt-12" onSubmit={submitStep}>
                        <div class="d-grid-2">
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            placeholder="Название шага"
                            value={newStepTitle}
                            onInput={(e) => setNewStepTitle(e.currentTarget.value)}
                          />
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            placeholder="Тег (ANKI / N4 / ЧТЕНИЕ)"
                            value={newStepTag}
                            onInput={(e) => setNewStepTag(e.currentTarget.value)}
                          />
                        </div>
                        <textarea
                          class="d-textarea"
                          placeholder="Краткий гайд или ссылка (необязательно)"
                          value={newStepGuide}
                          onInput={(e) => setNewStepGuide(e.currentTarget.value)}
                        />
                        <div class="d-row-end">
                          <button
                            type="button"
                            class="d-btn d-btn--sm"
                            onClick={() => setShowAddStep(false)}
                          >
                            Отмена
                          </button>
                          <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                            Добавить шаг
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button type="button" class="d-add" onClick={() => setShowAddStep(true)}>
                        + Добавить свой шаг в этап {currentStage.code}
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {jpTab === 'kanji' ? (
        <div class="d-stack" key="jp-kanji">
          <div class="d-row-between">
            <div class="d-seg" role="tablist" aria-label="Режим раздела кандзи и прописей">
              <button
                type="button"
                role="tab"
                aria-selected={kanjiMode === 'matrix'}
                class={kanjiMode === 'matrix' ? 'is-on' : ''}
                onClick={() => setKanjiMode('matrix')}
              >
                Матрица кандзи
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={kanjiMode === 'practice'}
                class={kanjiMode === 'practice' ? 'is-on' : ''}
                onClick={() => setKanjiMode('practice')}
              >
                Прописи 筆
              </button>
            </div>
          </div>

          {kanjiMode === 'matrix' ? (
            <KanjiMatrix
              statusMap={data.kanjiStatus}
              onSetStatus={(ch, next) => {
                set('kanjiStatus', (prev) => {
                  const copy = { ...prev };
                  if (next === null) delete copy[ch];
                  else copy[ch] = next;
                  return copy;
                });
              }}
              onAddToDeck={(entry) => {
                const exists = jpCards.some((c) => c.front.trim() === entry.char);
                if (exists) {
                  onNotify(`Кандзи ${entry.char} уже есть в колоде`);
                  return;
                }
                addCard(
                  set,
                  'jp',
                  entry.char,
                  `${entry.on} / ${entry.kun} · ${entry.meaning} (${entry.example})`,
                );
                onNotify(`Кандзи ${entry.char} добавлен в колоду 日本語`);
              }}
              onPracticeKanji={(ch) => {
                const entry = KANJI_SEED.find((k) => k.char === ch);
                setPracticeRequest((prev) => ({
                  char: ch,
                  level: entry?.level ?? 'ALL',
                  nonce: (prev?.nonce ?? 0) + 1,
                }));
                setKanjiMode('practice');
              }}
              onNotify={onNotify}
            />
          ) : (
            <KanaKanjiPractice
              practiceRequest={practiceRequest}
              practiceStats={data.practiceStats}
              onRecordPractice={(char, passed, score) => {
                set('practiceStats', (prev) => applyPracticeStat(prev, char, passed, score));
              }}
              onStudyCredit={(mins, ch) => {
                recordStudyActivity(set, today, {
                  minutes: mins,
                  mode: 'jp',
                  jpSessionType: 'reading',
                  coreHabit: 'jp',
                  habitItems: data.habitItems,
                  source: 'writing',
                  label: 'Прописи',
                });
                onNotify(`Пропись «${ch}» засчитана · +${mins} мин в JP и фокус`);
              }}
              onToggleHard={(char) => {
                set('practiceStats', (prev) => togglePracticeHardMap(prev, char));
              }}
              onNotify={onNotify}
            />
          )}
        </div>
      ) : null}

      {jpTab === 'course' ? (
        <JpCourseView
          key="jp-course"
          today={today}
          ui={ui}
          onNotify={onNotify}
          onOpenKana={() => setJpTab('kana')}
          kanaSummary={kanaSummary}
        />
      ) : null}

      {jpTab === 'exam' ? (
        <JlptExamSimulator key="jp-exam" today={today} ui={ui} onNotify={onNotify} />
      ) : null}

      {jpTab === 'ai' ? (
        <div class="d-stack" key="jp-ai">
          <JapaneseAiSensei
            onSaveVocab={(f, b) => addCard(set, 'jp', f, b, undefined, today)}
            onNotify={onNotify}
            onStudyCredit={(mins, src) => {
              recordStudyActivity(set, today, {
                minutes: mins,
                mode: 'jp',
                jpSessionType: 'grammar',
                coreHabit: 'jp',
                habitItems: data.habitItems,
                source: 'ai',
                label: 'Сэнсэй AI',
              });
              onNotify(`Сэнсэй (${src === 'gemini' ? 'AI' : 'офлайн'}) · +${mins} мин в JP и фокус`);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
