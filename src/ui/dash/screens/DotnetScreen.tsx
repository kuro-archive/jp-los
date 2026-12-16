import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  CAREER_CHANNELS,
  CAREER_HH_SKILLS_30,
  CAREER_HR_SCRIPTS,
  CAREER_LAUNCH_STEPS,
  CAREER_TEMPLATES,
  CAREER_TRAPS_20,
  CAREER_WHY_10,
  type CareerTrack,
  type LegendPassport,
} from '../../../data/career';
import {
  codeReviewCases,
  FLASHCARD_BLOCKS,
  type FlashcardBlockId,
} from '../../../data/dotnet';
import { DotnetAiCoach } from '../AiCoachPanel';
import { CardTitle } from '../CardTitle';
import { DOTNET_BLOCK_MODULES } from '../../../data/dotnet-academy';
import { DotnetAcademyTab, DotnetCareerHub } from '../DotnetAcademy';
import { dotnetBlockGuides } from '../../../data/dotnet-guides';
import { BookReader } from '../BookReader';
import type { DotnetBlockGuide } from '../../../data/dotnet-guides';
import { ConfirmDeleteBtn } from '../ConfirmDeleteBtn';
import { CSharpCodeView, renderRichCodeText } from '../csharp';
import { InterviewSim } from '../InterviewSim';
import {
  buildDotnetLearningPlan,
  LearningTrackHeader,
  summarizeTodayLedger,
} from '../LearningTrackHeader';
import { pickCard, type Card, type CrmStage, type UiApi } from '../data';
import { daysBetween, formatShort } from '../dates';
import {
  computeReviewForecast7d,
  isLeechCard,
  previewFsrsIntervals,
  resolveFsrsState,
  type FsrsGrade,
} from '../fsrs';
import {
  consumePendingSearchTarget,
  subscribeSearchTarget,
} from '../globalSearch';
import { IconBolt, IconEdit } from '../icons';
import type { Ymd } from '../model';
import {
  addCard,
  addCrmRow,
  addTechGap,
  addTechGapsBatch,
  answerCard,
  gradeCardSrs,
  importNetCards,
  patchCareer,
  patchLegend,
  patchSim,
  recordStudyActivity,
  removeCard,
  removeCrmRow,
  removeTechGap,
  sendGapToDeck,
  setCodeReviewNote,
  toggleCareerChannelToday,
  toggleCareerId,
  toggleCodeReview,
  toggleDotnetLab,
  toggleKnown,
  toggleMilestone,
  toggleTechGap,
  updateCrmRow,
} from '../ops';

type DotnetTab = 'deck' | 'academy' | 'cr' | 'sim' | 'hq' | 'career' | 'crm';
type HqSubTab = 'plan' | 'channels' | 'templates' | 'hr' | 'traps' | 'why' | 'legend';

const BLOCK_IDS: readonly FlashcardBlockId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Считаем только id, которые есть в актуальном seed: удалённые из кода кейсы не завышают счётчики. */
function countSeedDone(doneIds: readonly string[], seed: readonly { readonly id: string }[]): number {
  const done = new Set(doneIds);
  return seed.filter((item) => done.has(item.id)).length;
}

const CRM_STAGES: ReadonlyArray<{ readonly id: CrmStage; readonly label: string }> = [
  { id: 'lead', label: 'Шорт-лист' },
  { id: 'applied', label: 'Отклик' },
  { id: 'hr', label: 'HR скрининг' },
  { id: 'tech', label: 'Техсобес / CR' },
  { id: 'offer', label: 'Оффер' },
  { id: 'rejected', label: 'Пауза / Отказ' },
];

const LEGEND_FIELDS: ReadonlyArray<{
  readonly key: keyof LegendPassport;
  readonly label: string;
}> = [
  { key: 'arch', label: '1. Архитектура и эволюция команды (CRM → WMS .NET 10)' },
  { key: 'inc', label: '2. Боевой продовый инцидент (Redis stampede / Npgsql pool)' },
  { key: 'cicd', label: '3. CI/CD, GitHub Flow, релизы и миграции' },
  { key: 'load', label: '4. Нагрузка, объёмы БД и состав команды' },
  { key: 'trick', label: '5. Красные линии СБ / ЭТК / НПД / 18 лет / NDA' },
];

export interface DotnetScreenProps {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}

export function DotnetScreen({ today, ui, onNotify }: DotnetScreenProps) {
  const { data } = ui;
  const [tab, setTabRaw] = useState<DotnetTab>(() =>
    buildDotnetLearningPlan(data, today).nextAction.targetTab,
  );
  const [focusCard, setFocusCard] = useState<{ readonly query: string; readonly nonce: number } | null>(null);
  const [focusCrId, setFocusCrId] = useState<string | null>(null);
  const [focusLeechesNonce, setFocusLeechesNonce] = useState<number>(0);
  // Ручное переключение вкладок сбрасывает «прилипший» фокус из глобального поиска.
  const setTab = (next: DotnetTab): void => {
    setFocusCard(null);
    setFocusCrId(null);
    setTabRaw(next);
  };

  useEffect(() => {
    const applyTarget = (t: ReturnType<typeof consumePendingSearchTarget>): void => {
      if (!t || t.section !== 'dotnet') return;
      if (
        t.subtab === 'crm' ||
        t.subtab === 'sim' ||
        t.subtab === 'cr' ||
        t.subtab === 'deck' ||
        t.subtab === 'hq' ||
        t.subtab === 'academy' ||
        t.subtab === 'career'
      ) {
        setTabRaw(t.subtab);
      }
      if (t.kind === 'code_review') {
        setTabRaw('cr');
        if (t.id && t.id !== 'cr') setFocusCrId(t.id);
      } else if (t.kind === 'net_card') {
        setTabRaw('deck');
        if (t.id === 'leeches') {
          setFocusLeechesNonce(Date.now());
        } else if (t.queryText) {
          setFocusCard({ query: t.queryText, nonce: Date.now() });
        }
      }
    };
    applyTarget(consumePendingSearchTarget('dotnet'));
    return subscribeSearchTarget((t) => {
      if (t.section === 'dotnet') {
        consumePendingSearchTarget('dotnet');
        applyTarget(t);
      }
    });
  }, []);

  const netCards = useMemo(() => data.cards.filter((c) => c.deck === 'net'), [data.cards]);
  const netKnown = netCards.filter((c) => c.known).length;
  const readyGuides = Object.values(dotnetBlockGuides).filter((guide) => guide.ready);
  const allLabs = readyGuides.flatMap((guide) => guide.labs.map((lab) => `${guide.blockId}:${lab.id}`));
  const labsDone = allLabs.filter((id) => data.dotnetLabsDone[id]).length;
  const allLegendWritten = Object.values(data.legend).every((value) => value.trim() !== '');
  const guidesTotal = Object.keys(dotnetBlockGuides).length;
  const crDone = countSeedDone(data.codeReviewDone, codeReviewCases);
  const whyDone = countSeedDone(data.career.whyDone, CAREER_WHY_10);
  const launchDone = countSeedDone(data.career.launchDone, CAREER_LAUNCH_STEPS);
  const acadBlocksDone = DOTNET_BLOCK_MODULES.filter((m) => Boolean(data.lessonProgress[m.lessonId])).length;
  const readiness = [
    { label: 'Инженерные карточки', done: netCards.length > 0 && netKnown / netCards.length >= 0.85, progress: `${netKnown}/${netCards.length} · цель 85%`, next: 'довести освоение инженерных карточек до 85%' },
    { label: 'Live Code Review', done: codeReviewCases.length > 0 && crDone >= codeReviewCases.length, progress: `${crDone}/${codeReviewCases.length} кейсов`, next: 'разобрать оставшиеся кейсы Live Code Review' },
    { label: 'Практика руками', done: readyGuides.length === guidesTotal && labsDone === allLabs.length, progress: `загружено ${readyGuides.length}/${guidesTotal} блоков · лабы ${labsDone}/${allLabs.length}`, next: readyGuides.length < guidesTotal ? `наполнить и отметить готовыми блоки ${Object.values(dotnetBlockGuides).filter((guide) => !guide.ready).map((guide) => guide.blockId).join(', ')}` : 'закрыть оставшиеся лабы' },
    { label: 'Три почему / защита легенды', done: CAREER_WHY_10.length > 0 && whyDone >= CAREER_WHY_10.length && allLegendWritten, progress: `Три почему ${whyDone}/${CAREER_WHY_10.length} · легенда ${allLegendWritten ? 'заполнена' : 'не заполнена'}`, next: whyDone < CAREER_WHY_10.length ? 'пройти оставшиеся вопросы «Три почему»' : 'заполнить все поля защиты легенды' },
  ];
  const goReady = readiness.every((criterion) => criterion.done);
  const netPlan = useMemo(() => buildDotnetLearningPlan(data, today), [data, today]);
  const netTodayLedger = useMemo(
    () => summarizeTodayLedger(data, today, 'net'),
    [data, today],
  );
  const readinessDoneCount = readiness.filter((c) => c.done).length;

  return (
    <div class="d-stack">
      <LearningTrackHeader
        trackTitle="Порядок подготовки · Middle .NET"
        trackMark="学"
        mode="net"
        activeTab={tab}
        plan={netPlan}
        ledger={netTodayLedger}
        statusAside={goReady ? 'GO ✓' : `Go/No-Go ${readinessDoneCount}/${readiness.length}`}
        onSelectTab={(nextTab) => setTab(nextTab)}
        onRunNextStep={(action) => setTab(action.targetTab)}
      />

      <details class={goReady ? 'd-card d-readiness d-readiness-details is-ready' : 'd-card d-readiness d-readiness-details'}>
        <summary class="d-readiness-details__summary">
          <span>
            Критерии выхода на собесы (Go / No-Go) ·{' '}
            <strong class="d-num">{readinessDoneCount}/{readiness.length}</strong>
          </span>
          <span class="d-num d-muted-sm">{goReady ? 'ГОТОВ К ОФФЕРАМ ✓' : 'NO-GO · раскрыть'}</span>
        </summary>
        {goReady ? (
          <p class="d-readiness__success d-mt-8">
            ГОТОВ К ВЫХОДУ НА СОБЕСЫ — база закрыта головой и руками. Пора регать hh.ru и запускать отклики.
          </p>
        ) : (
          <ul class="d-readiness__list d-mt-8">
            {readiness.map((criterion) => (
              <li key={criterion.label} class={criterion.done ? 'is-done' : ''}>
                <span>{criterion.done ? '✓' : '○'} {criterion.label}</span>
                <small>{criterion.progress}</small>
              </li>
            ))}
          </ul>
        )}
      </details>

      {/* Внутренние табы раздела в порядке подготовки */}
      <div class="d-subtabs" role="tablist" aria-label="Разделы Middle .NET">
        <button
          type="button"
          class={tab === 'academy' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('academy')}
        >
          1. Академия 9 бл. 学 ({acadBlocksDone}/{DOTNET_BLOCK_MODULES.length})
        </button>
        <button
          type="button"
          class={tab === 'deck' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('deck')}
        >
          2. Колода и Учебник ({netKnown}/{netCards.length})
        </button>
        <button
          type="button"
          class={tab === 'cr' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('cr')}
        >
          3. Live Code Review ({crDone}/{codeReviewCases.length})
        </button>
        <button
          type="button"
          class={tab === 'sim' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('sim')}
        >
          4. Симулятор (15м)
        </button>
        <button
          type="button"
          class={tab === 'hq' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('hq')}
        >
          5. Штаб выхода ({launchDone}/{CAREER_LAUNCH_STEPS.length})
        </button>
        <button
          type="button"
          class={tab === 'career' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('career')}
        >
          Карьера и Оффер 職
        </button>
        <button
          type="button"
          class={tab === 'crm' ? 'd-subtab is-on' : 'd-subtab'}
          onClick={() => setTab('crm')}
        >
          CRM · Пробелы · НДФЛ ({data.crm.length})
        </button>
      </div>

      <div key={tab} class="d-view-enter">
        {tab === 'deck' ? (
          <DeckTab
            today={today}
            ui={ui}
            onNotify={onNotify}
            focus={focusCard}
            focusLeechesNonce={focusLeechesNonce}
          />
        ) : null}
        {tab === 'academy' ? <DotnetAcademyTab today={today} ui={ui} onNotify={onNotify} /> : null}
        {tab === 'cr' ? (
          <CodeReviewTab today={today} ui={ui} onNotify={onNotify} focusCaseId={focusCrId} />
        ) : null}
        {tab === 'sim' ? (
          <InterviewSim today={today} ui={ui} netCards={netCards} onNotify={onNotify} />
        ) : null}
        {tab === 'hq' ? <CareerHqTab today={today} ui={ui} onNotify={onNotify} /> : null}
        {tab === 'career' ? <DotnetCareerHub today={today} ui={ui} onNotify={onNotify} /> : null}
        {tab === 'crm' ? <CrmGapsTaxTab today={today} ui={ui} onNotify={onNotify} /> : null}
      </div>
    </div>
  );
}

/* ---------- 1) Колода 362+ карт + Блиц-экзамен ---------- */

interface BlitzState {
  readonly deck: readonly Card[];
  readonly idx: number;
  readonly revealed: boolean;
  readonly score: number;
  readonly missed: readonly Card[];
  readonly startedAt: number;
  readonly finishedSecs: number | null;
}

function fmtSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function DeckTab({
  today,
  ui,
  onNotify,
  focus,
  focusLeechesNonce = 0,
}: {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly focus?: { readonly query: string; readonly nonce: number } | null;
  readonly focusLeechesNonce?: number;
}) {
  const { data, set } = ui;
  const [blockFilter, setBlockFilter] = useState<FlashcardBlockId | 'all'>('all');
  const [leechesOnly, setLeechesOnly] = useState(false);
  const [deckPane, setDeckPane] = useState<'cards' | 'guide' | 'practice'>('cards');
  const [search, setSearch] = useState(focus?.query ?? '');
  const [flipped, setFlipped] = useState(false);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [showCardAi, setShowCardAi] = useState(false);
  const [newBlock, setNewBlock] = useState<FlashcardBlockId>(1);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  useEffect(() => {
    if (focus && focus.query.trim() !== '') {
      setBlockFilter('all');
      setLeechesOnly(false);
      setDeckPane('cards');
      setSearch(focus.query);
      setFlipped(false);
    }
  }, [focus?.nonce]);

  useEffect(() => {
    if (focusLeechesNonce > 0) {
      setBlockFilter('all');
      setLeechesOnly(true);
      setDeckPane('cards');
      setFlipped(false);
    }
  }, [focusLeechesNonce]);

  // Защита от спойлеров в правой колонке: свёрнуто по умолчанию + скрытие ответов
  const [listExpanded, setListExpanded] = useState(false);
  const [hideListAnswers, setHideListAnswers] = useState(true);
  const [revealedRowIds, setRevealedRowIds] = useState<Readonly<Record<string, boolean>>>({});

  // Режим «Блиц-экзамен (10 вопросов)» с живым таймером
  const [blitz, setBlitz] = useState<BlitzState | null>(null);
  const [blitzElapsed, setBlitzElapsed] = useState(0);

  useEffect(() => {
    if (!blitz || blitz.finishedSecs !== null) return;
    const id = window.setInterval(() => {
      setBlitzElapsed(Math.max(0, Math.floor((Date.now() - blitz.startedAt) / 1000)));
    }, 500);
    return () => window.clearInterval(id);
  }, [blitz]);

  const allNet = useMemo(() => data.cards.filter((c) => c.deck === 'net'), [data.cards]);
  const leechCount = useMemo(() => allNet.filter((c) => isLeechCard(c)).length, [allNet]);
  const forecast7d = useMemo(() => computeReviewForecast7d(allNet, today), [allNet, today]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allNet.filter((c) => {
      if (leechesOnly && !isLeechCard(c)) return false;
      if (blockFilter !== 'all' && (c.block ?? 1) !== blockFilter) return false;
      if (q !== '' && !c.front.toLowerCase().includes(q) && !c.back.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allNet, blockFilter, leechesOnly, search]);

  const activeCard = useMemo(() => pickCard(filtered, today), [filtered, today]);
  const activeIntervals = useMemo(
    () => (activeCard ? previewFsrsIntervals(activeCard, today) : null),
    [activeCard, today],
  );
  const activeFsrs = useMemo(
    () => (activeCard ? resolveFsrsState(activeCard, today) : null),
    [activeCard, today],
  );
  const knownFiltered = filtered.filter((c) => c.known).length;
  const blitzPoolSize = Math.min(10, (filtered.length >= 4 ? filtered : allNet).length);

  // Если карточка сменилась не из-за ответа (поиск, удаление, синхронизация) — показываем вопрос, а не ответ.
  useEffect(() => {
    setFlipped(false);
    setDraftAnswer('');
  }, [activeCard?.id]);

  const startBlitz = (): void => {
    const pool = [...(filtered.length >= 4 ? filtered : allNet)];
    if (pool.length === 0) return;
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const sample = pool.slice(0, Math.min(10, pool.length));
    setBlitzElapsed(0);
    setBlitz({
      deck: sample,
      idx: 0,
      revealed: false,
      score: 0,
      missed: [],
      startedAt: Date.now(),
      finishedSecs: null,
    });
  };

  const gradeBlitz = (knew: boolean): void => {
    if (!blitz || blitz.finishedSecs !== null) return;
    const card = blitz.deck[blitz.idx];
    if (!card) return;
    answerCard(set, card.id, knew, today, data.habitItems);
    const nextScore = knew ? blitz.score + 1 : blitz.score;
    const nextMissed = knew ? blitz.missed : [...blitz.missed, card];
    if (blitz.idx + 1 >= blitz.deck.length) {
      const secs = Math.max(1, Math.floor((Date.now() - blitz.startedAt) / 1000));
      setBlitz({
        ...blitz,
        score: nextScore,
        missed: nextMissed,
        revealed: false,
        finishedSecs: secs,
      });
    } else {
      setBlitz({
        ...blitz,
        idx: blitz.idx + 1,
        score: nextScore,
        missed: nextMissed,
        revealed: false,
      });
    }
  };

  const sendMissedToTechGaps = (): void => {
    if (!blitz || blitz.missed.length === 0) return;
    const count = addTechGapsBatch(
      set,
      blitz.missed.map((c) => c.front),
    );
    onNotify(
      count > 0
        ? `В «Техпробелы» отправлено вопросов: ${count}`
        : 'Эти вопросы уже есть в «Техпробелах»',
    );
  };

  const handleGradeFsrs = (grade: FsrsGrade): void => {
    if (!activeCard) return;
    gradeCardSrs(set, activeCard.id, grade, today, data.habitItems);
    setFlipped(false);
    setDraftAnswer('');
  };

  const handleAdd = (e: Event): void => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    addCard(set, 'net', front, back, newBlock);
    setFront('');
    setBack('');
    onNotify('Карточка добавлена в колоду .NET');
  };

  const handleImport = (e: Event): void => {
    e.preventDefault();
    const count = importNetCards(set, importText, newBlock);
    if (count > 0) {
      setImportText('');
      setImportOpen(false);
      onNotify(`Импортировано карточек: ${count}`);
    } else {
      onNotify('Новых карточек нет: дубликаты пропущены или формат не распознан (Anki .tsv/.txt через Tab или «Блок(1..9) | Вопрос | Ответ»)');
    }
  };

  const handleAnkiFileUpload = async (file: File): Promise<void> => {
    try {
      const raw = await file.text();
      const count = importNetCards(set, raw, newBlock);
      if (count > 0) {
        setImportOpen(false);
        onNotify(`Из файла Anki (${file.name}) добавлено карточек: ${count}`);
      } else {
        onNotify('В файле не найдено новых карточек (проверьте разделитель Tab или |)');
      }
    } catch (err: unknown) {
      onNotify(`Не удалось прочитать файл: ${String(err)}`);
    }
  };

  const toggleRowReveal = (id: string): void => {
    setRevealedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div class="d-stack">
      <div class="d-strip d-strip--wrap-desktop" role="group" aria-label="Блоки карточек .NET">
        <button
          type="button"
          class={blockFilter === 'all' && !leechesOnly ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => {
            setBlockFilter('all');
            setLeechesOnly(false);
            setFlipped(false);
          }}
        >
          Все блоки ({allNet.length})
        </button>
        <button
          type="button"
          class={leechesOnly ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          title="Карточки с частыми ошибками (FSRS lapses ≥ 2 или сложность ≥ 7.8)"
          onClick={() => {
            setLeechesOnly((v) => !v);
            setFlipped(false);
          }}
        >
          Хрупкие ({leechCount})
        </button>
        {BLOCK_IDS.map((b) => {
          const bCards = allNet.filter((c) => (c.block ?? 1) === b);
          const bKnown = bCards.filter((c) => c.known).length;
          return (
            <button
              type="button"
              key={b}
              class={blockFilter === b ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
              onClick={() => {
                setBlockFilter(b);
                setFlipped(false);
              }}
            >
              {FLASHCARD_BLOCKS[b]} ({bKnown}/{bCards.length})
            </button>
          );
        })}
      </div>

      <div class="d-subtabs" role="tablist" aria-label="Материалы выбранного блока">
        {([{ id: 'cards', label: 'Карточки' }, { id: 'guide', label: 'Учебник' }, { id: 'practice', label: 'Практика' }] as const).map((item) => <button type="button" key={item.id} role="tab" aria-selected={deckPane === item.id} class={deckPane === item.id ? 'd-subtab is-on' : 'd-subtab'} onClick={() => setDeckPane(item.id)}>{item.label}</button>)}
      </div>

      {deckPane === 'cards' ? (
      <div class="d-screen__grid">
        {/* Левая колонка: Тренировка SRS / Блиц-экзамен + Добавление / Импорт */}
        <div class="d-stack">
          <section class="d-card">
            <div class="d-row-between d-mb-12">
              <CardTitle
                mark="練"
                text={blitz ? `Блиц-экзамен (${blitz.deck.length} вопросов)` : 'Режим тренировки (SRS)'}
                aside={
                  blitz
                    ? `${fmtSeconds(blitz.finishedSecs ?? blitzElapsed)}`
                    : `${knownFiltered}/${filtered.length} усвоено`
                }
                extra="d-mb-0"
              />
              {blitz ? (
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => setBlitz(null)}
                >
                  Выйти из блица
                </button>
              ) : (
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--primary"
                  onClick={startBlitz}
                  disabled={blitzPoolSize === 0}
                  title={blitzPoolSize === 0 ? 'В колоде нет карточек' : undefined}
                >
                  <IconBolt size={13} />
                  <span>Блиц-экзамен ({blitzPoolSize})</span>
                </button>
              )}
            </div>

            {blitz ? (
              blitz.finishedSecs !== null ? (
                <div class="d-blitz-result">
                  <div class="d-row-between">
                    <div>
                      <span class="d-muted-sm">Результат блиц-прогона</span>
                      <div class="d-blitz-score d-num">
                        {blitz.score} / {blitz.deck.length}{' '}
                        <span class={blitz.score >= Math.ceil(blitz.deck.length * 0.8) ? 'is-pos' : 'is-acc'}>
                          ({Math.round((blitz.score / blitz.deck.length) * 100)}%)
                        </span>
                      </div>
                    </div>
                    <div class="d-num d-muted-sm">
                      Время: <strong>{fmtSeconds(blitz.finishedSecs)}</strong>
                    </div>
                  </div>

                  {blitz.missed.length > 0 ? (
                    <div class="d-mt-10">
                      <div class="d-muted-sm d-mb-6">
                        Ошибки / неуверенные ответы ({blitz.missed.length}):
                      </div>
                      <ul class="d-list">
                        {blitz.missed.map((mc) => (
                          <li key={mc.id} class="d-list__row">
                            <span class="d-body-sm">{renderRichCodeText(mc.front)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p class="d-empty d-mt-8">Чистый прогон {blitz.deck.length}/{blitz.deck.length} — отличная готовность к техсобесу!</p>
                  )}

                  <div class="d-row-between d-mt-12">
                    <button
                      type="button"
                      class="d-btn d-btn--sm d-btn--primary"
                      onClick={startBlitz}
                    >
                      Ещё раунд ({blitzPoolSize})
                    </button>
                    {blitz.missed.length > 0 ? (
                      <button
                        type="button"
                        class="d-btn d-btn--sm d-btn--plus"
                        onClick={sendMissedToTechGaps}
                      >
                        → Отправить ошибки в «Техпробелы» ({blitz.missed.length})
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                (() => {
                  const qCard = blitz.deck[blitz.idx]!;
                  return (
                    <>
                      <div class="d-row-between d-mb-8">
                        <span class="d-tag">{FLASHCARD_BLOCKS[qCard.block ?? 1]}</span>
                        <span class="d-muted-sm d-num">
                          Вопрос {blitz.idx + 1} из {blitz.deck.length} · счёт {blitz.score}
                        </span>
                      </div>
                      <div class="d-flip-scene d-trainer-scene">
                        <button
                          type="button"
                          class={blitz.revealed ? 'd-flip-card is-flipped' : 'd-flip-card'}
                          onClick={() => setBlitz({ ...blitz, revealed: !blitz.revealed })}
                        >
                          <span class="d-flip-face d-flip-face--front">
                            <span class="d-trainer-card__side">
                              БЛИЦ · ОТВЕТЬ ВСЛУХ И ПЕРЕВЕРНИ КАРТУ
                            </span>
                            <span class="d-trainer-card__body">
                              {renderRichCodeText(qCard.front)}
                            </span>
                          </span>
                          <span class="d-flip-face d-flip-face--back">
                            <span class="d-trainer-card__side">ЭТАЛОННЫЙ ОТВЕТ</span>
                            <span class="d-trainer-card__body">
                              {renderRichCodeText(qCard.back)}
                            </span>
                          </span>
                        </button>
                      </div>
                      <div class="d-flash__answers">
                        <button
                          type="button"
                          class="d-btn"
                          onClick={() => gradeBlitz(false)}
                        >
                          Поплыл / Ошибка
                        </button>
                        <button
                          type="button"
                          class="d-btn d-btn--plus"
                          onClick={() => gradeBlitz(true)}
                        >
                          Ответил чётко ✓
                        </button>
                      </div>
                    </>
                  );
                })()
              )
            ) : activeCard === null ? (
              <div class="d-empty-state">
                <p class="d-empty">
                  {leechesOnly
                    ? 'Хрупких карточек нет — проблемные темы закрыты.'
                    : search.trim()
                      ? `По запросу «${search.trim()}» карточек нет.`
                      : 'В выбранном блоке пока нет карточек.'}
                </p>
                {search.trim() || blockFilter !== 'all' || leechesOnly ? (
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-mt-10"
                    onClick={() => {
                      setSearch('');
                      setBlockFilter('all');
                      setLeechesOnly(false);
                    }}
                  >
                    Сбросить фильтры
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                {search.trim() ? (
                  <div class="d-filter-note">
                    <span>Тренировка по поиску «{search.trim()}» · {filtered.length} шт.</span>
                    <button type="button" class="d-link-btn" onClick={() => setSearch('')}>Сбросить</button>
                  </div>
                ) : null}
                <div class="d-row-between d-mb-8">
                  <div class="d-row-gap-6">
                    <span class="d-tag">
                      {FLASHCARD_BLOCKS[activeCard.block ?? 1]}
                    </span>
                    {isLeechCard(activeCard) ? <span class="d-tag is-warn">хрупкая</span> : null}
                  </div>
                  <span class="d-muted-sm d-num">
                    {activeFsrs
                      ? `FSRS S=${activeFsrs.stability.toFixed(1)}д · D=${activeFsrs.difficulty.toFixed(1)} · показов ${activeCard.seen}`
                      : `SRS box ${activeCard.box ?? 0} · показов ${activeCard.seen}`}
                  </span>
                </div>
                <div class="d-flip-scene d-trainer-scene">
                  <button
                    type="button"
                    class={flipped ? 'd-flip-card is-flipped' : 'd-flip-card'}
                    onClick={() => setFlipped((v) => !v)}
                  >
                    <span class="d-flip-face d-flip-face--front">
                      <span class="d-trainer-card__side">ВОПРОС (нажми для 3D-переворота)</span>
                      <span class="d-trainer-card__body">
                        {renderRichCodeText(activeCard.front)}
                      </span>
                    </span>
                    <span class="d-flip-face d-flip-face--back">
                      <span class="d-trainer-card__side">ОТВЕТ</span>
                      <span class="d-trainer-card__body">
                        {renderRichCodeText(activeCard.back)}
                      </span>
                    </span>
                  </button>
                </div>
                {activeIntervals ? (
                  <div class="d-fsrs-bar d-mt-10" role="group" aria-label="Оценка FSRS">
                    {activeIntervals.map((btn) => (
                      <button
                        key={btn.grade}
                        type="button"
                        class={`d-btn d-btn--sm d-fsrs-btn is-${btn.grade}`}
                        onClick={() => handleGradeFsrs(btn.grade)}
                      >
                        <span>{btn.label}</span>
                        <small class="d-num">{btn.intervalLabel}</small>
                      </button>
                    ))}
                  </div>
                ) : null}

                <div class="d-row-between d-mt-8">
                  <span class="d-muted-sm">
                    Оценка FSRS засчитывает привычку «Карточки .NET» и синхронизирована с Главной.
                  </span>
                  <button
                    type="button"
                    class="d-link-btn"
                    onClick={() => setShowCardAi((v) => !v)}
                  >
                    {showCardAi ? 'Скрыть AI-проверку' : 'Проверить ответ с AI'}
                  </button>
                </div>

                {showCardAi ? (
                  <div class="d-mt-8">
                    <textarea
                      class="d-textarea"
                      rows={2}
                      placeholder="Сформулируй свой ответ на вопрос карточки для разбора AI-тимлидом…"
                      value={draftAnswer}
                      onInput={(e) => setDraftAnswer(e.currentTarget.value)}
                    />
                    <DotnetAiCoach
                      mode="card"
                      topic={FLASHCARD_BLOCKS[activeCard.block ?? 1]}
                      prompt={activeCard.front}
                      reference={activeCard.back}
                      userAnswer={draftAnswer}
                      compact
                      onAddGap={(g) => {
                        addTechGapsBatch(set, [g], false);
                        onNotify('Пробел добавлен в «Техпробелы»');
                      }}
                      onStudyCredit={(mins, src) => {
                        recordStudyActivity(set, today, {
                          minutes: mins,
                          mode: 'net',
                          coreHabit: 'net',
                          habitItems: data.habitItems,
                          source: 'ai',
                          label: 'AI-разбор',
                        });
                        onNotify(`Разбор ${src === 'gemini' ? 'AI' : 'офлайн'} · +${mins} мин в фокус (.NET)`);
                      }}
                    />
                  </div>
                ) : null}

                {/* Прогноз нагрузки повторений FSRS на 7 дней */}
                <div class="d-fsrs-forecast d-mt-12" aria-label="Прогноз повторений FSRS на 7 дней">
                  <span class="d-fsrs-forecast__lbl">Прогноз повторений (7д):</span>
                  <div class="d-fsrs-forecast__bars">
                    {forecast7d.map((pt) => (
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
            )}
          </section>

          <section class="d-card">
            <CardTitle mark="新" text="Добавить / Импортировать карты" />
            <form class="d-form d-form--col" onSubmit={handleAdd}>
              <div class="d-cats">
                {BLOCK_IDS.map((b) => (
                  <button
                    type="button"
                    key={b}
                    class={newBlock === b ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
                    onClick={() => setNewBlock(b)}
                  >
                    Б{b}
                  </button>
                ))}
              </div>
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Вопрос на собеседовании"
                value={front}
                maxLength={240}
                onInput={(e) => setFront(e.currentTarget.value)}
              />
              <textarea
                class="d-textarea"
                placeholder="Чёткий инженерный ответ (код в `backticks` подсветится)"
                value={back}
                onInput={(e) => setBack(e.currentTarget.value)}
              />
              <div class="d-row-between">
                <button
                  type="button"
                  class="d-link-btn"
                  onClick={() => setImportOpen((v) => !v)}
                >
                  {importOpen ? 'Скрыть импорт Anki / TSV' : 'Импорт из Anki (.tsv / .txt) или строк'}
                </button>
                <button type="submit" class="d-btn d-btn--sm d-btn--plus">
                  + Добавить карту
                </button>
              </div>
            </form>

            {importOpen ? (
              <form class="d-form d-form--col d-mt-12" onSubmit={handleImport}>
                <p class="d-muted-sm">
                  Поддерживается стандартный экспорт из Anki (`.txt` / `.tsv` через `Tab`, с заголовками `#separator:tab` и очисткой HTML) или строки `Блок(1..9) | Вопрос | Ответ`. Карточки без номера блока попадут в Б{newBlock}.
                </p>
                <textarea
                  class="d-textarea d-num"
                  placeholder={'3\tЧем IMiddleware отличается от обычного?\tIMiddleware активируется из DI на каждый запрос...'}
                  value={importText}
                  onInput={(e) => setImportText(e.currentTarget.value)}
                />
                <div class="d-row-between">
                  <label class="d-btn d-btn--sm">
                    Загрузить файл Anki (.tsv / .txt)
                    <input
                      type="file"
                      accept=".tsv,.txt,text/tab-separated-values,text/plain"
                      hidden
                      onChange={(e) => {
                        const input = e.currentTarget;
                        const file = input.files?.[0];
                        input.value = '';
                        if (file !== undefined) void handleAnkiFileUpload(file);
                      }}
                    />
                  </label>
                  <button
                    type="submit"
                    class="d-btn d-btn--sm d-btn--primary"
                    disabled={importText.trim() === ''}
                  >
                    Импортировать текст
                  </button>
                </div>
              </form>
            ) : null}
          </section>
        </div>

        {/* Правая колонка: Справочник с защитой от спойлеров во время тренировки */}
        <section class="d-card">
          <div class="d-row-between d-mb-10">
            <CardTitle
              mark="庫"
              text="База вопросов колоды"
              aside={`${filtered.length} шт.`}
              extra="d-mb-0"
            />
            <div class="d-row-gap-6">
              {listExpanded || search.trim() !== '' ? (
                <button
                  type="button"
                  class={hideListAnswers ? 'd-btn d-btn--sm d-btn--plus' : 'd-btn d-btn--sm'}
                  onClick={() => setHideListAnswers((v) => !v)}
                >
                  {hideListAnswers ? 'Ответы скрыты' : 'Ответы видны'}
                </button>
              ) : null}
              <button
                type="button"
                class="d-btn d-btn--sm"
                onClick={() => setListExpanded((v) => !v)}
              >
                {listExpanded || search.trim() !== ''
                  ? 'Свернуть список'
                  : `Показать список (${filtered.length})`}
              </button>
            </div>
          </div>

          <input
            class="d-input d-input--compact d-mb-10"
            type="search"
            placeholder={`Поиск по ${filtered.length} карточкам (Span, Outbox, xmin…)`}
            value={search}
            onInput={(e) => setSearch(e.currentTarget.value)}
          />

          {!listExpanded && search.trim() === '' ? (
            <div class="d-spoiler-guard">
              <p class="d-empty">
                Список карточек свёрнут по умолчанию, чтобы не подглядывать ответы боковым зрением во время SRS-тренировки и блиц-экзамена.
              </p>
              <button
                type="button"
                class="d-btn d-btn--sm d-mt-10"
                onClick={() => setListExpanded(true)}
              >
                Развернуть базу вопросов без спойлеров ({filtered.length})
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <p class="d-empty">Ничего не найдено. Попробуйте другой запрос или «Все блоки».</p>
          ) : (
            <ul class="d-list d-scroll-tall">
              {filtered.map((card) => {
                const showAns = !hideListAnswers || Boolean(revealedRowIds[card.id]);
                return (
                  <li key={card.id} class="d-list__row d-list__row--top">
                    <div class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={card.known}
                        aria-label="Отметить выученной"
                        onChange={() => toggleKnown(set, card.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">
                          <span class="d-tag d-mr-6">Б{card.block ?? 1}</span>
                          {renderRichCodeText(card.front)}
                        </span>
                        {showAns ? (
                          <span class="d-task__due">{renderRichCodeText(card.back)}</span>
                        ) : (
                          <button
                            type="button"
                            class="d-link-btn d-mt-4"
                            onClick={() => toggleRowReveal(card.id)}
                          >
                            Показать ответ ▾
                          </button>
                        )}
                      </span>
                    </div>
                    <ConfirmDeleteBtn
                      iconOnly
                      ariaLabel="Удалить карточку"
                      onConfirm={() => removeCard(set, card.id)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      ) : blockFilter === 'all' ? (
        <section class="d-card d-block-picker">
          <p class="d-muted-sm d-mb-10">Выберите блок, чтобы открыть {deckPane === 'guide' ? 'учебник' : 'практику'}:</p>
          <div class="d-block-picker__grid">
            {BLOCK_IDS.map((b) => (
              <button type="button" key={b} class="d-block-picker__item" onClick={() => setBlockFilter(b)}>
                <strong>Б{b}</strong>
                <span>{FLASHCARD_BLOCKS[b].replace(/^Б\d+:\s*/, '')}</span>
              </button>
            ))}
          </div>
        </section>
      ) : deckPane === 'guide' ? (
        <BookReader
          key={`guide-${blockFilter}`}
          block={blockFilter}
          ui={ui}
          guide={dotnetBlockGuides[String(blockFilter)]}
        />
      ) : (
        <div class="d-stack" key={`practice-${blockFilter}`}>
          {dotnetBlockGuides[String(blockFilter)] ? (
            <PracticeGuidePane
              guide={dotnetBlockGuides[String(blockFilter)]!}
              ui={ui}
              today={today}
              onNotify={onNotify}
            />
          ) : null}
          <BookReader block={blockFilter} ui={ui} mode="practice" />
        </div>
      )}
    </div>
  );
}

function PracticeGuidePane({
  guide,
  ui,
  today,
  onNotify,
}: {
  readonly guide: DotnetBlockGuide;
  readonly ui: UiApi;
  readonly today: Ymd;
  readonly onNotify: (msg: string) => void;
}) {
  const { data, set } = ui;
  const labIds = guide.labs.map((lab) => `${guide.blockId}:${lab.id}`);
  const completed = labIds.filter((id) => data.dotnetLabsDone[id]).length;
  const toggleLab = (id: string, title: string): void => {
    const added = toggleDotnetLab(set, id, today, data.habitItems);
    if (added) {
      onNotify(`Лаба «${title}» закрыта · +10 мин в .NET и фокус`);
    }
  };
  return (
    <section class="d-card">
      <CardTitle mark="⌘" text="Практика" aside={`${completed}/${labIds.length} лаб`} />
      {(!guide.ready || guide.labs.length === 0) ? (
        <p class="d-muted-sm">Практические лабы этого блока ещё не загружены.</p>
      ) : null}
      {guide.labs.map((lab) => {
        const id = `${guide.blockId}:${lab.id}`;
        return (
          <article class="d-guide-lab" key={id}>
            <label>
              <input
                type="checkbox"
                checked={Boolean(data.dotnetLabsDone[id])}
                onChange={() => toggleLab(id, lab.title)}
              />
              <strong>{lab.title}</strong>
            </label>
            <p>{lab.goal}</p>
            <ol>
              {lab.steps.map((step, index) => (
                <li key={`${id}-${index}`}>{step}</li>
              ))}
            </ol>
            <p class="d-guide-lab__verify"><strong>Проверка:</strong> {lab.verify}</p>
          </article>
        );
      })}
    </section>
  );
}

/* ---------- 2) Live Code Review (16 кейсов) ---------- */

function CodeReviewTab({
  today,
  ui,
  onNotify,
  focusCaseId,
}: {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
  readonly focusCaseId?: string | null;
}) {
  const { data, set } = ui;
  const [selectedId, setSelectedId] = useState<string>(
    focusCaseId ?? codeReviewCases[0]?.id ?? 'cr1',
  );
  const [showBugs, setShowBugs] = useState(false);

  useEffect(() => {
    if (focusCaseId) {
      setSelectedId(focusCaseId);
      setShowBugs(false);
    }
  }, [focusCaseId]);

  const current = useMemo(
    () => codeReviewCases.find((c) => c.id === selectedId) ?? codeReviewCases[0],
    [selectedId],
  );
  const isDone = current ? data.codeReviewDone.includes(current.id) : false;
  const myNotes = current ? (data.codeReviewNotes[current.id] ?? '') : '';

  const copyCode = async (): Promise<void> => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.code);
      onNotify(`Код кейса «${current.title}» скопирован`);
    } catch {
      onNotify('Не удалось скопировать код');
    }
  };

  return (
    <div class="d-master-detail">
      <section class="d-card">
        <CardTitle
          mark="審"
          text="Кейсы C# (.NET)"
          aside={`${countSeedDone(data.codeReviewDone, codeReviewCases)}/${codeReviewCases.length}`}
        />
        <ul class="d-list">
          {codeReviewCases.map((item) => {
            const done = data.codeReviewDone.includes(item.id);
            const hasNote = Boolean(data.codeReviewNotes[item.id]?.trim());
            const active = item.id === current?.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  class={active ? 'd-note-item is-on' : 'd-note-item'}
                  onClick={() => {
                    setSelectedId(item.id);
                    setShowBugs(false);
                  }}
                >
                  <span class="d-note-item__title">
                    {done ? '✓ ' : ''}
                    {item.title}
                    {hasNote ? (
                      <span class="d-note-pill" title="Есть своя заметка">
                        <IconEdit size={11} />
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {current ? (
        <section class="d-card">
          <div class="d-row-between d-mb-12">
            <CardTitle mark="碼" text={current.title} extra="d-mb-0" />
            <div class="d-row-gap-6">
              <button type="button" class="d-btn d-btn--sm" onClick={() => void copyCode()}>
                Копировать код
              </button>
              <button
                type="button"
                class={isDone ? 'd-btn d-btn--sm d-btn--plus' : 'd-btn d-btn--sm'}
                onClick={() => toggleCodeReview(set, current.id, today, data.habitItems)}
              >
                {isDone ? 'Разобрано ✓' : 'Отметить «Разобрано»'}
              </button>
            </div>
          </div>

          <p class="d-empty d-mb-10">
            Сначала найди архитектурные, конкурентные и SQL/memory баги глазами по строкам, зафиксируй свои гипотезы ниже и сравни с эталоном.
          </p>

          <CSharpCodeView code={current.code} />

          <label class="d-field d-mt-12 d-mb-0">
            <span class="d-field__label">
              Мои найденные баги (до открытия разбора · автосохранение в синхронизацию)
            </span>
            <textarea
              class="d-textarea d-cr-notes"
              rows={3}
              placeholder="Напр.: 1) строка 6 — Captive Dependency DbContext в Singleton; 2) нет CancellationToken; 3) гонка при чтении..."
              value={myNotes}
              onInput={(e) => setCodeReviewNote(set, current.id, e.currentTarget.value)}
            />
          </label>

          <DotnetAiCoach
            mode="cr"
            topic={current.title}
            prompt={current.code}
            reference={current.bugs.join('\n')}
            userAnswer={myNotes}
            onAddGap={(g) => {
              addTechGapsBatch(set, [g], false);
              onNotify('Пробел добавлен в «Техпробелы»');
            }}
            onStudyCredit={(mins, src) => {
              recordStudyActivity(set, today, {
                minutes: mins,
                mode: 'net',
                coreHabit: 'code',
                habitItems: data.habitItems,
                source: 'code_review',
                label: 'Code Review AI',
              });
              onNotify(`Live CR ${src === 'gemini' ? 'AI' : 'офлайн'} · +${mins} мин в фокус (.NET)`);
            }}
          />

          <div class="d-mt-12">
            <button
              type="button"
              class="d-btn d-btn--sm d-btn--primary"
              onClick={() => setShowBugs((v) => !v)}
            >
              {showBugs
                ? 'Скрыть разбор'
                : `Сравнить с эталонным разбором (${current.bugs.length} проблем)`}
            </button>
          </div>

          {showBugs ? (
            <ul class="d-bug-list d-mt-12">
              {current.bugs.map((bug, idx) => (
                <li key={idx} class="d-bug-item">
                  <span class="d-num d-bug-num">0{idx + 1}</span>
                  <span>{renderRichCodeText(bug)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/* ---------- 3) Штаб выхода на рынок ---------- */

function CareerHqTab({
  today,
  ui,
  onNotify,
}: {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}) {
  const { data, set } = ui;
  const [sub, setSub] = useState<HqSubTab>('plan');
  const [trackFilter, setTrackFilter] = useState<CareerTrack | 'all'>('ru-middle');
  const [openGuideId, setOpenGuideId] = useState<string | null>(CAREER_LAUNCH_STEPS[0]?.id ?? null);
  const [openWhyId, setOpenWhyId] = useState<string | null>('why_01');
  const [tplRecipient, setTplRecipient] = useState('');
  const [tplCompany, setTplCompany] = useState('');
  const [tplRole, setTplRole] = useState('');

  const substituteTemplate = (raw: string): string => {
    let out = raw;
    const rec = tplRecipient.trim();
    const comp = tplCompany.trim();
    const role = tplRole.trim();
    if (rec !== '') {
      out = out.replace(/\[Имя\]|\[Name\]/g, rec);
    }
    if (comp !== '') {
      out = out.replace(/\[Компания\]|\[Название\]|\[Company\]/g, comp);
    }
    if (role !== '') {
      out = out
        .replace(/\[Название роли\]|\[Position\]/g, role)
        .replace(/\[интеграциям \/ API \/ WMS\]/g, role);
    }
    return out;
  };

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Скопировано: ${label}`);
    } catch {
      onNotify('Не удалось скопировать в буфер');
    }
  };

  const checkedTodayIds =
    data.career.channelsCheckedDay === today ? data.career.channelsCheckedIds : [];
  const totalChannels = CAREER_CHANNELS.reduce((s, g) => s + g.items.length, 0);

  const ruTemplatesCount = CAREER_TEMPLATES.filter((t) => t.track === 'ru-middle').length;
  const jpTemplatesCount = CAREER_TEMPLATES.filter((t) => t.track === 'jp-senior').length;
  const visibleTemplates =
    trackFilter === 'all'
      ? CAREER_TEMPLATES
      : CAREER_TEMPLATES.filter((t) => t.track === trackFilter);

  const ruHrCount = CAREER_HR_SCRIPTS.filter((h) => h.track === 'ru-middle').length;
  const jpHrCount = CAREER_HR_SCRIPTS.filter((h) => h.track === 'jp-senior').length;
  const visibleHrScripts =
    trackFilter === 'all'
      ? CAREER_HR_SCRIPTS
      : CAREER_HR_SCRIPTS.filter((h) => h.track === trackFilter);

  const renderTrackFilter = (ruCount: number, jpCount: number, allCount: number) => (
    <div class="d-career-track-bar" role="group" aria-label="Фильтр трека карьеры">
      <button
        type="button"
        class={
          trackFilter === 'ru-middle'
            ? 'd-cat d-cat--sm d-career-track-pill is-on is-active'
            : 'd-cat d-cat--sm d-career-track-pill'
        }
        aria-pressed={trackFilter === 'ru-middle'}
        onClick={() => setTrackFilter('ru-middle')}
      >
        РФ Middle .NET (сейчас) <span class="d-num">({ruCount})</span>
      </button>
      <button
        type="button"
        class={
          trackFilter === 'jp-senior'
            ? 'd-cat d-cat--sm d-career-track-pill is-on is-active'
            : 'd-cat d-cat--sm d-career-track-pill'
        }
        aria-pressed={trackFilter === 'jp-senior'}
        onClick={() => setTrackFilter('jp-senior')}
      >
        Токио · Senior <span class="d-num">({jpCount})</span>
      </button>
      <button
        type="button"
        class={
          trackFilter === 'all'
            ? 'd-cat d-cat--sm d-career-track-pill is-on is-active'
            : 'd-cat d-cat--sm d-career-track-pill'
        }
        aria-pressed={trackFilter === 'all'}
        onClick={() => setTrackFilter('all')}
      >
        Все <span class="d-num">({allCount})</span>
      </button>
    </div>
  );

  return (
    <div class="d-stack">
      <div class="d-strip" role="tablist" aria-label="Вкладки штаба карьеры">
        <button
          type="button"
          class={sub === 'plan' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('plan')}
        >
          План ({countSeedDone(data.career.launchDone, CAREER_LAUNCH_STEPS)}/{CAREER_LAUNCH_STEPS.length})
        </button>
        <button
          type="button"
          class={sub === 'channels' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('channels')}
        >
          Каналы ({checkedTodayIds.length}/{totalChannels})
        </button>
        <button
          type="button"
          class={sub === 'templates' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('templates')}
        >
          Шаблоны ({CAREER_TEMPLATES.length})
        </button>
        <button
          type="button"
          class={sub === 'hr' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('hr')}
        >
          HR / СБ ({CAREER_HR_SCRIPTS.length})
        </button>
        <button
          type="button"
          class={sub === 'traps' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('traps')}
        >
          Ловушки ({countSeedDone(data.career.trapsDone, CAREER_TRAPS_20)}/{CAREER_TRAPS_20.length})
        </button>
        <button
          type="button"
          class={sub === 'why' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('why')}
        >
          Три почему ({countSeedDone(data.career.whyDone, CAREER_WHY_10)}/{CAREER_WHY_10.length})
        </button>
        <button
          type="button"
          class={sub === 'legend' ? 'd-cat d-cat--sm is-on' : 'd-cat d-cat--sm'}
          onClick={() => setSub('legend')}
        >
          Паспорт легенды
        </button>
      </div>

      {sub === 'plan' ? (
        <section class="d-card">
          <CardTitle
            mark="策"
            text="План запуска поиска Middle .NET (12 шагов)"
            aside={`${countSeedDone(data.career.launchDone, CAREER_LAUNCH_STEPS)}/${CAREER_LAUNCH_STEPS.length}`}
          />
          <ul class="d-list">
            {CAREER_LAUNCH_STEPS.map((st) => {
              const done = data.career.launchDone.includes(st.id);
              const expanded = openGuideId === st.id;
              return (
                <li key={st.id} class="d-step-block">
                  <div class={done ? 'd-task is-done' : 'd-task'}>
                    <label class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={done}
                        onChange={() => toggleCareerId(set, 'launchDone', st.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">
                          <span class="d-tag d-mr-6">{st.week}</span>
                          <span class="d-tag d-mr-6">{st.tag}</span>
                          {st.title}
                        </span>
                      </span>
                    </label>
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setOpenGuideId(expanded ? null : st.id)}
                    >
                      {expanded ? 'Скрыть' : 'Гайд'}
                    </button>
                  </div>
                  {expanded ? <pre class="d-guide-box">{st.guide}</pre> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {sub === 'channels' ? (
        <div class="d-stack">
          {CAREER_CHANNELS.map((grp) => (
            <section key={grp.group} class="d-card">
              <CardTitle mark="網" text={grp.group} aside="чек на сегодня" />
              <div class="d-screen__grid">
                {grp.items.map((ch) => {
                  const checked = checkedTodayIds.includes(ch.id);
                  return (
                    <div key={ch.id} class="d-channel-card">
                      <label class="d-task__main">
                        <input
                          type="checkbox"
                          class="d-checkbox"
                          checked={checked}
                          onChange={() => toggleCareerChannelToday(set, today, ch.id)}
                        />
                        <span class="d-task__text">
                          <span class="d-task__label">
                            <strong>{ch.name}</strong> · <span class="d-muted-sm">{ch.meta}</span>
                          </span>
                          <span class="d-task__due">{ch.note}</span>
                        </span>
                      </label>
                      <a
                        class="d-btn d-btn--sm"
                        href={ch.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        ↗
                      </a>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {sub === 'templates' ? (
        <div class="d-stack">
          {renderTrackFilter(ruTemplatesCount, jpTemplatesCount, CAREER_TEMPLATES.length)}

          <section class="d-card d-tpl-vars">
            <div class="d-row-between d-mb-10">
              <CardTitle
                mark="変"
                text={`Автоподстановка переменных для шаблонов (${visibleTemplates.length})`}
                aside="в реальном времени"
                extra="d-mb-0"
              />
              {tplRecipient || tplCompany || tplRole ? (
                <button
                  type="button"
                  class="d-link-btn"
                  onClick={() => {
                    setTplRecipient('');
                    setTplCompany('');
                    setTplRole('');
                  }}
                >
                  Очистить поля
                </button>
              ) : null}
            </div>
            <div class="d-grid-3">
              <label class="d-field d-mb-0">
                <span class="d-field__label">Имя рекрутера / лида</span>
                <input
                  class="d-input d-input--compact"
                  type="text"
                  placeholder="[Имя] — напр. Алексей"
                  value={tplRecipient}
                  onInput={(e) => setTplRecipient(e.currentTarget.value)}
                />
              </label>
              <label class="d-field d-mb-0">
                <span class="d-field__label">Компания / продукт</span>
                <input
                  class="d-input d-input--compact"
                  type="text"
                  placeholder="[Компания] — напр. Nord Clan"
                  value={tplCompany}
                  onInput={(e) => setTplCompany(e.currentTarget.value)}
                />
              </label>
              <label class="d-field d-mb-0">
                <span class="d-field__label">Роль / доменный фокус</span>
                <input
                  class="d-input d-input--compact"
                  type="text"
                  placeholder="[Роль / проект] — напр. Middle .NET (WMS)"
                  value={tplRole}
                  onInput={(e) => setTplRole(e.currentTarget.value)}
                />
              </label>
            </div>
          </section>

          {trackFilter !== 'jp-senior' ? (
            <section class="d-card d-tpl-card">
              <div class="d-tpl-head">
                <CardTitle mark="技" text="30 ключевых навыков для hh.ru / Хабр" extra="d-mb-0" />
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--plus"
                  onClick={() => void copyText(CAREER_HH_SKILLS_30, '30 навыков hh.ru')}
                >
                  Копировать
                </button>
              </div>
              <p class="d-guide-box d-tpl-body">{CAREER_HH_SKILLS_30}</p>
            </section>
          ) : null}

          <div class="d-screen__grid">
            {visibleTemplates.map((tpl) => {
              const rendered = substituteTemplate(tpl.text);
              return (
                <section key={tpl.id} class="d-card d-tpl-card">
                  <div class="d-tpl-head">
                    <CardTitle mark={tpl.code} text={tpl.title} extra="d-mb-0" />
                    <button
                      type="button"
                      class="d-btn d-btn--sm d-btn--plus"
                      onClick={() => void copyText(rendered, tpl.title)}
                    >
                      Копировать
                    </button>
                  </div>
                  <p class="d-empty d-tpl-when">{tpl.when}</p>
                  <pre class="d-guide-box d-tpl-body">{rendered}</pre>
                </section>
              );
            })}
          </div>
        </div>
      ) : null}

      {sub === 'hr' ? (
        <div class="d-stack">
          {renderTrackFilter(ruHrCount, jpHrCount, CAREER_HR_SCRIPTS.length)}
          <div class="d-screen__grid">
            {visibleHrScripts.map((hr) => (
              <section key={hr.id} class="d-card">
                <CardTitle mark="答" text={hr.q} aside={hr.tag} />
                {hr.warn ? <p class="d-error">{hr.warn}</p> : null}
                <pre class="d-guide-box">{hr.a}</pre>
                <button
                  type="button"
                  class="d-btn d-btn--sm d-mt-10"
                  onClick={() => void copyText(hr.a, hr.tag)}
                >
                  Скопировать ответ
                </button>
              </section>
            ))}
          </div>
        </div>
      ) : null}

      {sub === 'traps' ? (
        <section class="d-card">
          <CardTitle
            mark="罠"
            text="20 ловушек техсобесов и антифрода 2026"
            aside={`${countSeedDone(data.career.trapsDone, CAREER_TRAPS_20)}/${CAREER_TRAPS_20.length} отработано`}
          />
          <ul class="d-list">
            {CAREER_TRAPS_20.map((tr) => {
              const done = data.career.trapsDone.includes(tr.id);
              return (
                <li key={tr.id} class={done ? 'd-task is-done' : 'd-task'}>
                  <label class="d-task__main">
                    <input
                      type="checkbox"
                      class="d-checkbox"
                      checked={done}
                      onChange={() => toggleCareerId(set, 'trapsDone', tr.id)}
                    />
                    <span class="d-task__text">
                      <span class="d-task__label">
                        <span class="d-tag d-mr-6">{tr.cat}</span>
                        {tr.text}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {sub === 'why' ? (
        <section class="d-card">
          <CardTitle
            mark="問"
            text="Защита опыта «Три почему» (10 глубоких вопросов по резюме)"
            aside={`${countSeedDone(data.career.whyDone, CAREER_WHY_10)}/${CAREER_WHY_10.length}`}
          />
          <ul class="d-list">
            {CAREER_WHY_10.map((item) => {
              const done = data.career.whyDone.includes(item.id);
              const open = openWhyId === item.id;
              return (
                <li key={item.id} class="d-step-block">
                  <div class={done ? 'd-task is-done' : 'd-task'}>
                    <label class="d-task__main">
                      <input
                        type="checkbox"
                        class="d-checkbox"
                        checked={done}
                        onChange={() => toggleCareerId(set, 'whyDone', item.id)}
                      />
                      <span class="d-task__text">
                        <span class="d-task__label">
                          <span class="d-tag d-mr-6">{item.tag}</span>
                          {item.q}
                        </span>
                      </span>
                    </label>
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setOpenWhyId(open ? null : item.id)}
                    >
                      {open ? 'Скрыть' : 'Ответ'}
                    </button>
                  </div>
                  {open ? <pre class="d-guide-box">{item.a}</pre> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {sub === 'legend' ? (
        <section class="d-card">
          <CardTitle
            mark="証"
            text="Паспорт легенды (5 опорных блоков)"
            aside="сохраняется автоматически"
          />
          <div class="d-stack">
            {LEGEND_FIELDS.map((f) => (
              <label key={f.key} class="d-field d-mb-0">
                <span class="d-field__label">{f.label}</span>
                <textarea
                  class="d-textarea"
                  value={data.legend[f.key]}
                  onInput={(e) => patchLegend(set, { [f.key]: e.currentTarget.value })}
                />
              </label>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/* ---------- 4) CRM-воронка, Техпробелы (→ В колоду) и калькулятор НДФЛ/НПД ---------- */

function CrmGapsTaxTab({
  today,
  ui,
  onNotify,
}: {
  readonly today: Ymd;
  readonly ui: UiApi;
  readonly onNotify: (msg: string) => void;
}) {
  const { data, set } = ui;
  const [company, setCompany] = useState('');
  const [channel, setChannel] = useState('@rabotacschap');
  const [salary, setSalary] = useState('200–240к net');
  const [stage, setStage] = useState<CrmStage>('applied');
  const [note, setNote] = useState('');
  const [editCrmId, setEditCrmId] = useState<string | null>(null);
  const [editCompany, setEditCompany] = useState('');
  const [editChannel, setEditChannel] = useState('');
  const [editSalary, setEditSalary] = useState('');
  const [editNote, setEditNote] = useState('');

  const [gapText, setGapText] = useState('');
  const [gapModalId, setGapModalId] = useState<string | null>(null);
  const [gapCardQ, setGapCardQ] = useState('');
  const [gapCardA, setGapCardA] = useState('');
  const [gapCardBlock, setGapCardBlock] = useState<FlashcardBlockId>(1);

  const submitCrm = (e: Event): void => {
    e.preventDefault();
    if (!company.trim()) return;
    addCrmRow(set, { company, channel, salary, stage, note }, today);
    setCompany('');
    setNote('');
    onNotify('Компания добавлена в CRM-воронку');
  };

  const submitGap = (e: Event): void => {
    e.preventDefault();
    if (!gapText.trim()) return;
    addTechGap(set, gapText);
    setGapText('');
  };

  const openGapToDeck = (id: string, text: string): void => {
    setGapModalId(id);
    setGapCardQ(text);
    setGapCardA('');
  };

  const confirmGapToDeck = (e: Event): void => {
    e.preventDefault();
    if (!gapModalId || !gapCardQ.trim() || !gapCardA.trim()) return;
    sendGapToDeck(set, gapModalId, gapCardQ, gapCardA, gapCardBlock, today);
    setGapModalId(null);
    setGapCardQ('');
    setGapCardA('');
    onNotify('Техпробел связан с FSRS-карточкой и назначен к повторению на сегодня');
  };

  // Прогрессивный калькулятор НДФЛ (13% до 2.4 млн ₽/год, 15% свыше) и лимита НПД (2.4 млн ₽/год, 6% юрлицам)
  const ndfl = useMemo(() => {
    const netM = Math.max(50_000, data.career.ndflNetMonthly || 220_000);
    const annNet = netM * 12;
    const t13NetCap = 2_400_000 * 0.87;
    const annGross =
      annNet <= t13NetCap ? annNet / 0.87 : 2_400_000 + (annNet - t13NetCap) / 0.85;
    const mGross = Math.round(annGross / 12);
    const effRate = ((1 - annNet / annGross) * 100).toFixed(2);
    const noDropGross = Math.round(netM <= 174_000 ? netM / 0.87 : netM / 0.85);
    const month15 =
      annGross <= 2_400_000 ? 'Нет (весь год 13%)' : `с ${Math.min(12, Math.ceil(2_400_000 / mGross))}-го мес.`;
    const npdGrossM = netM / 0.94;
    const npdMonths = 2_400_000 / npdGrossM;
    const npdText =
      npdMonths >= 12 ? 'Хватает на 12 мес. ✓' : `Лимит 2.4M за ${npdMonths.toFixed(1)} мес.`;
    return { netM, mGross, annGross: Math.round(annGross), effRate, noDropGross, month15, npdText };
  }, [data.career.ndflNetMonthly]);

  const techCount = data.crm.filter((r) => r.stage === 'tech').length;
  const offerCount = data.crm.filter((r) => r.stage === 'offer').length;
  const [funnelFilter, setFunnelFilter] = useState<CrmStage | 'all'>('all');

  const funnelStats = useMemo(() => {
    const total = data.crm.length;
    const stages: ReadonlyArray<{ readonly id: CrmStage; readonly label: string }> = [
      { id: 'applied', label: 'Отклик' },
      { id: 'hr', label: 'Скрининг' },
      { id: 'tech', label: 'Техсобес' },
      { id: 'offer', label: 'Оффер' },
      { id: 'rejected', label: 'Отказ' },
    ];
    return stages.map((st) => {
      const cnt =
        st.id === 'applied'
          ? data.crm.filter((r) => r.stage === 'applied' || r.stage === 'lead').length
          : data.crm.filter((r) => r.stage === st.id).length;
      const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
      return { ...st, cnt, pct };
    });
  }, [data.crm]);

  const visibleCrm = useMemo(() => {
    if (funnelFilter === 'all') return data.crm;
    if (funnelFilter === 'applied') {
      return data.crm.filter((r) => r.stage === 'applied' || r.stage === 'lead');
    }
    return data.crm.filter((r) => r.stage === funnelFilter);
  }, [data.crm, funnelFilter]);

  return (
    <div class="d-screen__grid">
      {/* Левая колонка: CRM-воронка */}
      <div class="d-stack">
        <section class="d-card">
          <CardTitle
            mark="管"
            text="CRM-воронка откликов"
            aside={`всего ${data.crm.length} · тех ${techCount} · офферы ${offerCount}`}
          />

          {/* Визуальная воронка по этапам с конверсией и клик-фильтрацией */}
          <div class="d-funnel" role="group" aria-label="Фильтр воронки по этапам">
            {funnelStats.map((fs) => {
              const active = funnelFilter === fs.id;
              return (
                <button
                  type="button"
                  key={fs.id}
                  class={active ? `d-funnel__step is-${fs.id} is-on` : `d-funnel__step is-${fs.id}`}
                  onClick={() => setFunnelFilter((prev) => (prev === fs.id ? 'all' : fs.id))}
                >
                  <span class="d-funnel__lbl">{fs.label}</span>
                  <strong class="d-funnel__val d-num">{fs.cnt}</strong>
                  <span class="d-funnel__pct d-num">{fs.pct}%</span>
                  <span class="d-funnel__bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(fs.cnt > 0 ? 12 : 0, fs.pct)}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
          {funnelFilter !== 'all' ? (
            <div class="d-row-between d-mb-10">
              <span class="d-muted-sm">
                Фильтр этапа активен ({visibleCrm.length} из {data.crm.length})
              </span>
              <button
                type="button"
                class="d-link-btn"
                onClick={() => setFunnelFilter('all')}
              >
                Показать все этапы
              </button>
            </div>
          ) : null}

          <form class="d-form d-form--col" onSubmit={submitCrm}>
            <div class="d-grid-2">
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Компания *"
                value={company}
                onInput={(e) => setCompany(e.currentTarget.value)}
              />
              <input
                class="d-input d-input--compact"
                type="text"
                placeholder="Канал (TG / Хабр / GetMatch)"
                value={channel}
                onInput={(e) => setChannel(e.currentTarget.value)}
              />
            </div>
            <div class="d-grid-2">
              <input
                class="d-input d-input--compact d-num"
                type="text"
                placeholder="Вилка (200–240к)"
                value={salary}
                onInput={(e) => setSalary(e.currentTarget.value)}
              />
              <select
                class="d-input d-input--compact"
                value={stage}
                onChange={(e) => setStage(e.currentTarget.value as CrmStage)}
              >
                {CRM_STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              class="d-input d-input--compact"
              type="text"
              placeholder="Заметка / СБ / часовой пояс / стек"
              value={note}
              onInput={(e) => setNote(e.currentTarget.value)}
            />
            <button type="submit" class="d-btn d-btn--plus">
              + Добавить в воронку
            </button>
          </form>

          {visibleCrm.length === 0 ? (
            <p class="d-empty d-mt-12">
              {data.crm.length === 0
                ? 'Откликов пока нет — добавь первую компанию выше.'
                : 'На выбранном этапе пока нет компаний.'}
            </p>
          ) : (
            <ul class="d-list d-mt-12">
              {visibleCrm.map((row) => {
                const ageDays = daysBetween(row.updatedDay, today);
                const needsFollowUp =
                  (row.stage === 'applied' || row.stage === 'hr') && ageDays >= 3;
                return (
                  <li
                    key={row.id}
                    class={needsFollowUp ? 'd-crm-row d-crm-row--stale' : 'd-crm-row'}
                  >
                    <div class="d-row-between">
                      <div class="d-row-gap-6 d-wrap">
                        <strong>{row.company}</strong>
                        {needsFollowUp ? (
                          <span class="d-followup-badge d-num" title={`Без движения ${ageDays} дн.`}>
                            Пора дожать ({ageDays >= 4 ? `${ageDays} дн.` : '3+ дн.'})
                          </span>
                        ) : null}
                      </div>
                      <span class="d-muted-sm d-num">
                        {row.salary ? `${row.salary} · ` : ''}
                        {formatShort(row.updatedDay)}
                      </span>
                    </div>
                    {editCrmId === row.id ? (
                      <form
                        class="d-form d-form--col d-mt-8"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!editCompany.trim()) return;
                          updateCrmRow(
                            set,
                            row.id,
                            {
                              company: editCompany.trim(),
                              channel: editChannel.trim() || row.channel,
                              salary: editSalary.trim(),
                              note: editNote.trim(),
                            },
                            today,
                          );
                          setEditCrmId(null);
                          onNotify('Запись CRM обновлена');
                        }}
                      >
                        <div class="d-grid-2">
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            value={editCompany}
                            placeholder="Компания"
                            onInput={(e) => setEditCompany(e.currentTarget.value)}
                          />
                          <input
                            class="d-input d-input--compact d-num"
                            type="text"
                            value={editSalary}
                            placeholder="Вилка"
                            onInput={(e) => setEditSalary(e.currentTarget.value)}
                          />
                        </div>
                        <div class="d-grid-2">
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            value={editChannel}
                            placeholder="Канал"
                            onInput={(e) => setEditChannel(e.currentTarget.value)}
                          />
                          <input
                            class="d-input d-input--compact"
                            type="text"
                            value={editNote}
                            placeholder="Заметка / дата фоллоу-апа"
                            onInput={(e) => setEditNote(e.currentTarget.value)}
                          />
                        </div>
                        <div class="d-row-end">
                          <button type="button" class="d-btn d-btn--sm" onClick={() => setEditCrmId(null)}>
                            Отмена
                          </button>
                          <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                            Сохранить
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div class="d-muted-sm">
                        {row.channel}
                        {row.note ? ` · ${row.note}` : ''}
                      </div>
                    )}
                    <div class="d-row-between d-mt-8">
                      <div class="d-cats">
                        {CRM_STAGES.map((st) => (
                          <button
                            type="button"
                            key={st.id}
                            class={row.stage === st.id ? 'd-cat d-cat--xs is-on' : 'd-cat d-cat--xs'}
                            onClick={() => {
                              updateCrmRow(set, row.id, { stage: st.id }, today);
                              if (
                                st.id === 'offer' &&
                                data.milestones.some((m) => m.id === 'm4' && !m.done)
                              ) {
                                toggleMilestone(set, 'm4', today);
                                onNotify('Оффер получен! Веха m4 (Middle .NET) отмечена ✓');
                              }
                            }}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                      <div class="d-row-gap-6">
                        <button
                          type="button"
                          class="d-icon-btn"
                          aria-label="Редактировать запись CRM"
                          onClick={() => {
                            if (editCrmId === row.id) {
                              setEditCrmId(null);
                              return;
                            }
                            setEditCrmId(row.id);
                            setEditCompany(row.company);
                            setEditChannel(row.channel);
                            setEditSalary(row.salary);
                            setEditNote(row.note);
                          }}
                        >
                          <IconEdit size={13} />
                        </button>
                        <ConfirmDeleteBtn iconOnly ariaLabel="Удалить компанию из CRM" onConfirm={() => removeCrmRow(set, row.id)} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Правая колонка: Техпробелы + Калькулятор НДФЛ/НПД */}
      <div class="d-stack">
        <section class="d-card">
          <CardTitle
            mark="穴"
            text="Техпробелы с собеседований"
            aside={`${data.techGaps.filter((g) => !g.done).length} открыто`}
          />
          <form class="d-form" onSubmit={submitGap}>
            <input
              class="d-input d-input--compact"
              type="text"
              placeholder="Вопрос, где поплыл на собесе…"
              value={gapText}
              onInput={(e) => setGapText(e.currentTarget.value)}
            />
            <button type="submit" class="d-btn d-btn--sm d-btn--plus">
              +
            </button>
          </form>

          {gapModalId !== null ? (
            <form class="d-card d-mt-12" onSubmit={confirmGapToDeck}>
              <CardTitle mark="転" text="Отправить техпробел в колоду .NET" />
              <div class="d-cats d-mb-8">
                {BLOCK_IDS.map((b) => (
                  <button
                    type="button"
                    key={b}
                    class={gapCardBlock === b ? 'd-cat d-cat--xs is-on' : 'd-cat d-cat--xs'}
                    onClick={() => setGapCardBlock(b)}
                  >
                    Б{b}
                  </button>
                ))}
              </div>
              <input
                class="d-input d-input--compact d-mb-8"
                type="text"
                value={gapCardQ}
                onInput={(e) => setGapCardQ(e.currentTarget.value)}
              />
              <textarea
                class="d-textarea"
                placeholder="Запиши точный ответ для закрепления в SRS…"
                value={gapCardA}
                onInput={(e) => setGapCardA(e.currentTarget.value)}
              />
              <div class="d-row-end d-mt-8">
                <button type="button" class="d-btn d-btn--sm" onClick={() => setGapModalId(null)}>
                  Отмена
                </button>
                <button type="submit" class="d-btn d-btn--sm d-btn--primary">
                  Сохранить в колоду
                </button>
              </div>
            </form>
          ) : null}

          <ul class="d-list d-mt-10">
            {data.techGaps.map((g) => {
              const reviews = g.successReviews ?? 0;
              const readyToClose = !g.done && g.inDeck && reviews >= 2;
              return (
                <li key={g.id} class={g.done ? 'd-task d-task--gap is-done' : 'd-task d-task--gap'}>
                  <label class="d-task__main">
                    <input
                      type="checkbox"
                      class="d-checkbox"
                      checked={g.done}
                      onChange={() => toggleTechGap(set, g.id)}
                    />
                    <span class="d-task__text">
                      <span class="d-task__label">{g.text}</span>
                      {g.inDeck && !g.done ? (
                        <span class="d-task__due d-num">
                          FSRS закреплений: {reviews}/2
                          {readyToClose ? ' · можно закрыть' : ''}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  <div class="d-task__acts">
                    {readyToClose ? (
                      <button
                        type="button"
                        class="d-btn d-btn--sm d-btn--plus"
                        onClick={() => {
                          toggleTechGap(set, g.id);
                          onNotify('Техпробел закрыт после закрепления в FSRS ✓');
                        }}
                      >
                        Закрыть ✓
                      </button>
                    ) : g.inDeck ? (
                      <span class="d-badge-done">в FSRS</span>
                    ) : (
                      <button
                        type="button"
                        class="d-btn d-btn--sm"
                        onClick={() => openGapToDeck(g.id, g.text)}
                      >
                        → В FSRS
                      </button>
                    )}
                    <ConfirmDeleteBtn iconOnly ariaLabel="Удалить техпробел" onConfirm={() => removeTechGap(set, g.id)} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section class="d-card">
          <CardTitle mark="税" text="Калькулятор ТК РФ (НДФЛ 13/15%) и НПД (6%)" />
          <label class="d-field">
            <span class="d-field__label">Желаемая сумма на руки (net в месяц, ₽)</span>
            <input
              class="d-input d-num"
              type="number"
              step={5000}
              min={50000}
              value={data.career.ndflNetMonthly}
              onInput={(e) => {
                // Пустое поле/промежуточный ввод не перезаписываем дефолтом — сохраняем только валидное число.
                const n = Number(e.currentTarget.value);
                if (e.currentTarget.value !== '' && Number.isFinite(n) && n > 0) patchCareer(set, { ndflNetMonthly: n });
              }}
            />
          </label>
          <dl class="d-rows">
            <div class="d-row">
              <dt>Оклад до вычета (средний gross/мес)</dt>
              <dd class="d-num">{ndfl.mGross.toLocaleString('ru-RU')} ₽</dd>
            </div>
            <div class="d-row">
              <dt>Годовой доход gross (для 2-НДФЛ CoE)</dt>
              <dd class="d-num">{ndfl.annGross.toLocaleString('ru-RU')} ₽</dd>
            </div>
            <div class="d-row">
              <dt>Эффективная ставка НДФЛ за год</dt>
              <dd class="d-num">{ndfl.effRate}%</dd>
            </div>
            <div class="d-row">
              <dt>Переход на ставку 15% (&gt;2.4 млн ₽)</dt>
              <dd class="d-num">{ndfl.month15}</dd>
            </div>
            <div class="d-row">
              <dt>Оклад gross без просадки net осенью</dt>
              <dd class="d-num">{ndfl.noDropGross.toLocaleString('ru-RU')} ₽</dd>
            </div>
            <div class="d-row">
              <dt>Самозанятость НПД (лимит 2.4M / 6%)</dt>
              <dd class="d-num">{ndfl.npdText}</dd>
            </div>
          </dl>
          <div class="d-row-between d-mt-12">
            <span class="d-muted-sm">
              При жизни на 35 000 ₽/мес можно откладывать{' '}
              <strong class="d-num is-acc">
                {Math.max(0, data.career.ndflNetMonthly - 35_000).toLocaleString('ru-RU')} ₽/мес
              </strong>
            </span>
            <button
              type="button"
              class="d-btn d-btn--sm d-btn--accent"
              onClick={() => {
                const estSave = Math.max(
                  50_000,
                  Math.round((data.career.ndflNetMonthly - 35_000) / 5_000) * 5_000,
                );
                patchSim(set, { monthlySaveRub: estSave });
                onNotify(
                  `В симулятор CoE (Финансы) передано ${estSave.toLocaleString('ru-RU')} ₽/мес`,
                );
              }}
            >
              Примерить в CoE →
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
