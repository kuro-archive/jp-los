import { useCallback, useMemo } from 'preact/hooks';
import {
  CAREER_LAUNCH_STEPS,
  defaultLegendPassport,
  defaultTechGaps,
  type LegendPassport,
} from '../../data/career';
import {
  codeReviewCases,
  defaultFlashcards,
  type FlashcardBlockId,
} from '../../data/dotnet';
import { extraFlashcards } from '../../data/dotnet-extra';
import { seniorFlashcards } from '../../data/dotnet-extra-senior';
import {
  DOC_CHECKLIST_SEED,
  type DocCheckItemSeed,
  type DocGroupId,
  type DocStatus,
} from '../../data/documents';
import {
  defaultDebts,
  type DebtScheduleItem,
} from '../../data/finance';
import {
  defaultJpCards,
  defaultJpStages,
  type JpLink,
} from '../../data/japanese';
import {
  defaultMilestones,
  defaultPlanStages,
  type MilestoneSeed,
} from '../../data/plan';
import {
  defaultSubjects,
  defaultTasks as defaultStudyTasks,
} from '../../data/study';
import type { AppState, DocRecord } from '../../domain/types';
import {
  colDocs,
  diffList,
  diffMap,
  diffOne,
  readList,
  readMap,
  readOne,
  seedList,
  seedOne,
  type Guard,
} from '../../store/docs';
import {
  deviceId,
  getState,
  putDocs,
  useLiveState,
  type Migration,
} from '../../store/live';
import type { KanjiMark } from '../../data/kanji';
import type { DayMode } from './dayMode';
import type { FsrsState } from './fsrs';
import type { SectionId, Ymd } from './model';
import type { MentorActionItem } from './mentorContext';
import type { PracticeCharStat } from './practiceEval';
import { kvGet } from './store';

/* ---------- Типы всех синхронизируемых коллекций Life OS ---------- */

export interface Task {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly due: Ymd | null;
  /** Для задач учёбы — привязка к предмету/курсу. */
  readonly subjectId?: string;
}

export interface StudySubject {
  readonly id: string;
  readonly title: string;
  readonly tag: string;
  readonly note: string;
}

export interface Step {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly tag?: string;
  readonly guide?: string;
}

export interface ProjectStage {
  readonly id: string;
  readonly code: string;
  readonly date: string;
  readonly title: string;
  readonly summary: string;
  readonly unlockRule?: string;
  readonly steps: readonly Step[];
}

export interface Project {
  readonly id: string;
  readonly title: string;
  /** Мастер-проект с этапами (например JP28) или плоский проект с шагами. */
  readonly stages?: readonly ProjectStage[];
  readonly steps: readonly Step[];
  readonly archived?: boolean;
}

export type Milestone = MilestoneSeed;

export interface Note {
  readonly id: string;
  readonly title: string;
  readonly collection: string;
  readonly body: string;
  readonly updatedAt: number;
  readonly archived?: boolean;
}

export interface ListEntry {
  readonly id: string;
  readonly text: string;
  readonly meta: string;
  readonly done: boolean;
  readonly archived?: boolean;
}

export interface CustomList {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly items: readonly ListEntry[];
  readonly archived?: boolean;
}

export type DeckId = 'jp' | 'net';

export interface Card {
  readonly id: string;
  readonly deck: DeckId;
  readonly block?: FlashcardBlockId;
  readonly front: string;
  readonly back: string;
  readonly known: boolean;
  readonly seen: number;
  /** SRS-коробка 0..5, дата следующего показа и адаптивное состояние FSRS-lite. */
  readonly box?: number;
  readonly due?: Ymd | null;
  readonly nextReviewAt?: Ymd | null;
  readonly fsrs?: FsrsState;
}

export interface HabitItem {
  readonly id: string;
  readonly label: string;
}

export type CoreHabit = 'jp' | 'net' | 'code';

export function matchCoreHabit(habit: HabitItem): CoreHabit | null {
  if (habit.id === 'jp' || habit.id === 'net' || habit.id === 'code') return habit.id;
  const label = habit.label.normalize('NFKC').toLocaleLowerCase().trim();
  if (/японск|(^|\W)jp($|\W)|にほんご/.test(label)) return 'jp';
  if (/\.net|карточ/.test(label)) return 'net';
  if (/код/.test(label)) return 'code';
  return null;
}

export type JpSessionType = 'anki' | 'grammar' | 'reading' | 'listening';
export type JpTypeLog = Readonly<Record<string, JpSessionType>>;
export type FlashDoneLog = Readonly<Record<string, number>>;
export type CodeReviewNotesLog = Readonly<Record<string, string>>;

export interface Wish {
  readonly id: string;
  readonly text: string;
  readonly priceText: string;
  readonly startedAt: number;
}

export type Budget = 'm30' | 'h12' | 'h3';

export interface TimerState {
  readonly endsAt: number;
  readonly totalMs: number;
  readonly mode?: 'focus' | 'jp' | 'net';
}

export interface NowState {
  readonly pinned: string | null;
  readonly budget: Budget;
  readonly timer: TimerState | null;
}

export type HabitLog = Readonly<Record<string, readonly string[]>>;
export type FocusLog = Readonly<Record<string, number>>;
/** Минуты японского по дням: 'YYYY-MM-DD' -> минуты. */
export type JpHoursLog = Readonly<Record<string, number>>;

export type StudyLedgerMode = 'jp' | 'net' | 'focus';
export type StudyLedgerSource =
  | 'kana'
  | 'writing'
  | 'lesson'
  | 'fsrs'
  | 'code_review'
  | 'lab'
  | 'exam'
  | 'sim'
  | 'ai'
  | 'timer'
  | 'manual'
  | 'other';

export interface StudyLedgerEntry {
  readonly mode: StudyLedgerMode;
  readonly source: StudyLedgerSource;
  readonly label: string;
  readonly minutes: number;
  readonly count: number;
}

/** Дневной журнал начислений по активностям: 'YYYY-MM-DD' -> агрегированные записи. */
export type StudyLedgerLog = Readonly<Record<string, readonly StudyLedgerEntry[]>>;

export type DebtItem = DebtScheduleItem;

export interface SimSettings {
  readonly scenario: 'A' | 'B';
  readonly monthlySaveRub: number;
  readonly startMonths: number;
  readonly fxRate: number;
  readonly housing: '1k' | 'share';
}

export type CrmStage = 'lead' | 'applied' | 'hr' | 'tech' | 'offer' | 'rejected';

export interface CrmRow {
  readonly id: string;
  readonly company: string;
  readonly channel: string;
  readonly salary: string;
  readonly stage: CrmStage;
  readonly note: string;
  readonly updatedDay: Ymd;
}

export interface TechGap {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly inDeck?: boolean;
  readonly sourceBlock?: FlashcardBlockId;
  readonly linkedCardId?: string;
  readonly successReviews?: number;
}

export type DocCheckItem = DocCheckItemSeed;
export type { DocGroupId, DocStatus };

export interface CareerState {
  readonly launchDone: readonly string[];
  readonly trapsDone: readonly string[];
  readonly whyDone: readonly string[];
  readonly channelsCheckedDay: Ymd;
  readonly channelsCheckedIds: readonly string[];
  readonly ndflNetMonthly: number;
}

export interface JpStep {
  readonly id: string;
  readonly tag: string;
  readonly mins: number;
  readonly mobile: boolean;
  readonly done: boolean;
  readonly title: string;
  readonly guide: string;
  readonly links?: readonly JpLink[];
}

export interface JpStage {
  readonly id: string;
  readonly code: string;
  readonly short: string;
  readonly date: string;
  readonly targetHours: number;
  readonly title: string;
  readonly summary: string;
  readonly steps: readonly JpStep[];
}

export interface JpVocabState {
  readonly words: number;
  readonly kanji: number;
  /** Ручная поправка базовых часов до ведения дневного лога (в минутах). */
  readonly baseMinutes: number;
}

export interface LessonProgressEntry {
  readonly doneAt: Ymd;
  readonly quizScore?: number;
}

export type ExamTrackId = 'jlpt_n5' | 'jlpt_n4' | 'jlpt_n3' | 'itpec_fe' | 'dotnet_check';

export interface ExamAttempt {
  readonly id: string;
  readonly track: ExamTrackId;
  readonly day: Ymd;
  readonly score: number;
  readonly total: number;
  readonly passed: boolean;
}

export interface MentorChatTurn {
  readonly id: string;
  readonly role: 'user' | 'mentor';
  readonly text: string;
  readonly at: number;
  readonly headline?: string;
  readonly warning?: string;
  readonly followUp?: string;
  readonly actions?: readonly MentorActionItem[];
  readonly provider?: string;
  readonly model?: string;
}

export interface MentorMemoryFact {
  readonly id: string;
  readonly text: string;
  readonly source: 'auto' | 'user';
  readonly createdAt: number;
}

export function rhythmModeForDay(
  today: Ymd,
  overrides: Readonly<Record<Ymd, boolean>>,
  hasShiftIncome: boolean,
): boolean {
  return overrides[today] ?? hasShiftIncome;
}

export interface UiData {
  readonly tasks: readonly Task[];
  readonly study: readonly Task[];
  readonly studySubjects: readonly StudySubject[];
  readonly projects: readonly Project[];
  readonly milestones: readonly Milestone[];
  readonly notes: readonly Note[];
  readonly lists: readonly CustomList[];
  readonly cards: readonly Card[];
  readonly wishes: readonly Wish[];
  readonly inbox: string;
  readonly habitItems: readonly HabitItem[];
  readonly habits: HabitLog;
  readonly rhythmShiftDays: Readonly<Record<Ymd, boolean>>;
  readonly dayModes: Readonly<Record<Ymd, DayMode>>;
  readonly dotnetLabsDone: Readonly<Record<string, boolean>>;
  readonly focus: FocusLog;
  readonly now: NowState;
  readonly debts: readonly DebtItem[];
  readonly bnplLocks: readonly string[];
  readonly sim: SimSettings;
  readonly codeReviewDone: readonly string[];
  readonly codeReviewNotes: CodeReviewNotesLog;
  readonly unlockedStages: readonly string[];
  readonly crm: readonly CrmRow[];
  readonly techGaps: readonly TechGap[];
  readonly legend: LegendPassport;
  readonly career: CareerState;
  readonly jpLog: JpHoursLog;
  readonly jpTypeLog: JpTypeLog;
  readonly jpVocab: JpVocabState;
  readonly jpStages: readonly JpStage[];
  readonly kanjiStatus: Readonly<Record<string, KanjiMark>>;
  readonly practiceStats: Readonly<Record<string, PracticeCharStat>>;
  readonly flashLog: FlashDoneLog;
  readonly docChecklist: readonly DocCheckItem[];
  readonly lessonProgress: Readonly<Record<string, LessonProgressEntry>>;
  readonly examHistory: readonly ExamAttempt[];
  readonly careerChecklist: Readonly<Record<string, boolean>>;
  readonly studyLedger: StudyLedgerLog;
  readonly mentorHistory: readonly MentorChatTurn[];
  readonly mentorMemories: readonly MentorMemoryFact[];
}

export type Setter = <K extends keyof UiData>(
  key: K,
  next: UiData[K] | ((prev: UiData[K]) => UiData[K]),
) => void;

export interface UiApi {
  readonly data: UiData;
  readonly set: Setter;
}

/* ---------- Начальные сиды из реальных данных JP28 ---------- */

export const DEFAULT_CARDS: readonly Card[] = [
  ...defaultJpCards.map<Card>((c) => ({
    id: c.id,
    deck: 'jp',
    front: c.front,
    back: c.back,
    known: false,
    seen: 0,
    box: 0,
    due: null,
  })),
  ...[...defaultFlashcards, ...extraFlashcards, ...seniorFlashcards].map<Card>((c) => ({
    id: c.id,
    deck: 'net',
    block: c.b,
    front: c.q,
    back: c.a,
    known: false,
    seen: 0,
    box: 0,
    due: null,
  })),
];

export const DEFAULT_STUDY_TASKS: readonly Task[] = defaultStudyTasks.map((t) => ({
  id: t.id,
  text: t.title,
  done: t.done,
  due: t.due,
  subjectId: t.subjectId,
}));

export const DEFAULT_STUDY_SUBJECTS: readonly StudySubject[] = [...defaultSubjects];

export const DEFAULT_JP28_PROJECT: Project = {
  id: 'proj_jp28_master',
  title: 'Мастер-план JP28 · Вылет до 01.10.2028',
  archived: false,
  steps: [],
  stages: defaultPlanStages.map((st) => ({
    id: `pst_${st.code}`,
    code: st.code,
    date: st.date,
    title: st.title,
    summary: st.summary,
    unlockRule: st.unlockRule,
    steps: st.steps.map((s) => ({
      id: s.id,
      text: s.title,
      done: s.done,
      tag: s.tag,
      guide: s.guide,
    })),
  })),
};

export const DEFAULT_JP_STAGES: readonly JpStage[] = defaultJpStages.map((st) => ({
  id: `jpst_${st.code}`,
  code: st.code,
  short: st.short,
  date: st.date,
  targetHours: st.targetHours,
  title: st.title,
  summary: st.summary,
  steps: st.steps.map((s) => ({
    id: s.id,
    tag: s.tag,
    mins: s.mins,
    mobile: s.mobile,
    done: s.done,
    title: s.title,
    guide: s.guide,
    links: s.links,
  })),
}));

export const DEFAULT_LISTS: readonly CustomList[] = [
  {
    id: 'list_books',
    title: 'Книги и учебники',
    icon: '本',
    items: [
      { id: 'li_b1', text: 'Genki I (3rd Edition)', meta: 'N5 грамматика', done: false },
      { id: 'li_b2', text: 'Genki II (3rd Edition)', meta: 'N4 база CoE', done: false },
      { id: 'li_b3', text: 'Quartet I', meta: 'Переход к N3', done: false },
      { id: 'li_b4', text: 'CLR via C# / Pro .NET Memory Management', meta: 'Блок 1 CLR/GC', done: false },
    ],
  },
  {
    id: 'list_pack_jp',
    title: 'Сбор чемодана и документов в Японию',
    icon: '旅',
    items: [
      { id: 'li_p1', text: '2 загранпаспорта РФ + сканы в облаке', meta: 'Документы', done: false },
      { id: 'li_p2', text: 'Оригинал диплома СПО + апостиль / перевод', meta: 'Виза', done: false },
      { id: 'li_p3', text: 'Сертификаты JLPT N5 / N4 и ITPEC FE', meta: 'CoE / 技人国', done: false },
      { id: 'li_p4', text: 'Нотариальная доверенность в РФ', meta: 'Юр. щит', done: false },
    ],
  },
  {
    id: 'list_games',
    title: 'Отдых · Switch / New 3DS LL',
    icon: '遊',
    items: [
      { id: 'li_g1', text: 'Игры на японском после N4 (визуальные новеллы / JRPG)', meta: 'Практика чтения', done: false },
    ],
  },
];

export const DEFAULT_SIM: SimSettings = {
  scenario: 'B',
  monthlySaveRub: 185_000,
  startMonths: 18,
  fxRate: 0.75,
  housing: '1k',
};

export const DEFAULT_CAREER: CareerState = {
  launchDone: [],
  trapsDone: [],
  whyDone: [],
  channelsCheckedDay: '2026-12-01',
  channelsCheckedIds: [],
  ndflNetMonthly: 220_000,
};

export const DEFAULT_HABIT_ITEMS: readonly HabitItem[] = [
  { id: 'jp', label: 'Японский' },
  { id: 'net', label: 'Карточки .NET' },
  { id: 'code', label: 'Код руками' },
];

export const DEFAULT_JP_VOCAB: JpVocabState = {
  words: 0,
  kanji: 0,
  baseMinutes: 0,
};

export const EMPTY_DATA: UiData = {
  tasks: [],
  study: DEFAULT_STUDY_TASKS,
  studySubjects: DEFAULT_STUDY_SUBJECTS,
  projects: [DEFAULT_JP28_PROJECT],
  milestones: [...defaultMilestones],
  notes: [],
  lists: DEFAULT_LISTS,
  cards: DEFAULT_CARDS,
  wishes: [],
  inbox: '',
  habitItems: DEFAULT_HABIT_ITEMS,
  habits: {},
  rhythmShiftDays: {},
  dayModes: {},
  dotnetLabsDone: {},
  focus: {},
  now: { pinned: null, budget: 'h12', timer: null },
  debts: [...defaultDebts],
  bnplLocks: [],
  sim: DEFAULT_SIM,
  codeReviewDone: [],
  codeReviewNotes: {},
  unlockedStages: [],
  crm: [],
  techGaps: [...defaultTechGaps],
  legend: defaultLegendPassport,
  career: DEFAULT_CAREER,
  jpLog: {},
  jpTypeLog: {},
  jpVocab: DEFAULT_JP_VOCAB,
  jpStages: DEFAULT_JP_STAGES,
  kanjiStatus: {},
  practiceStats: {},
  flashLog: {},
  docChecklist: [...DOC_CHECKLIST_SEED],
  lessonProgress: {},
  examHistory: [],
  careerChecklist: {},
  studyLedger: {},
  mentorHistory: [],
  mentorMemories: [],
};

/* ---------- Guard-функции для чтения из AppState.docs ---------- */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every(isStr);

const isTask: Guard<Task> = (v): v is Task =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['text']) &&
  isBool(v['done']) &&
  (v['due'] === null || isStr(v['due']));

const isStudySubject: Guard<StudySubject> = (v): v is StudySubject =>
  isObj(v) && isStr(v['id']) && isStr(v['title']) && isStr(v['tag']) && isStr(v['note']);

const isStep: Guard<Step> = (v): v is Step =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isBool(v['done']);

const isProjectStage: Guard<ProjectStage> = (v): v is ProjectStage =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['code']) &&
  isStr(v['title']) &&
  Array.isArray(v['steps']) &&
  v['steps'].every(isStep);

const isProject: Guard<Project> = (v): v is Project =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  Array.isArray(v['steps']) &&
  v['steps'].every(isStep) &&
  (v['stages'] === undefined || (Array.isArray(v['stages']) && v['stages'].every(isProjectStage)));

const isMilestone: Guard<Milestone> = (v): v is Milestone =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['code']) &&
  isStr(v['title']) &&
  isBool(v['done']) &&
  isStr(v['date']);

const isNote: Guard<Note> = (v): v is Note =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['collection']) &&
  isStr(v['body']) &&
  isNum(v['updatedAt']);

const isListEntry: Guard<ListEntry> = (v): v is ListEntry =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isStr(v['meta']) && isBool(v['done']);

const isCustomList: Guard<CustomList> = (v): v is CustomList =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['icon']) &&
  Array.isArray(v['items']) &&
  v['items'].every(isListEntry);

const isCard: Guard<Card> = (v): v is Card =>
  isObj(v) &&
  isStr(v['id']) &&
  (v['deck'] === 'jp' || v['deck'] === 'net') &&
  isStr(v['front']) &&
  isStr(v['back']) &&
  isBool(v['known']) &&
  isNum(v['seen']);

const isWish: Guard<Wish> = (v): v is Wish =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isStr(v['priceText']) && isNum(v['startedAt']);

const isTimer = (v: unknown): v is TimerState =>
  isObj(v) && isNum(v['endsAt']) && isNum(v['totalMs']);

const isNow: Guard<NowState> = (v): v is NowState =>
  isObj(v) &&
  (v['pinned'] === null || isStr(v['pinned'])) &&
  (v['budget'] === 'm30' || v['budget'] === 'h12' || v['budget'] === 'h3') &&
  (v['timer'] === null || isTimer(v['timer']));

const isDebtItem: Guard<DebtItem> = (v): v is DebtItem =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['deadlineLabel']) &&
  isStr(v['due']) &&
  isNum(v['amtMinor']) &&
  isBool(v['paid']);

const isSimSettings: Guard<SimSettings> = (v): v is SimSettings =>
  isObj(v) &&
  (v['scenario'] === 'A' || v['scenario'] === 'B') &&
  isNum(v['monthlySaveRub']) &&
  isNum(v['startMonths']) &&
  isNum(v['fxRate']) &&
  (v['housing'] === '1k' || v['housing'] === 'share');

const isCrmRow: Guard<CrmRow> = (v): v is CrmRow =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['company']) &&
  isStr(v['channel']) &&
  isStr(v['salary']) &&
  isStr(v['stage']) &&
  isStr(v['note']) &&
  isStr(v['updatedDay']);

const isTechGap: Guard<TechGap> = (v): v is TechGap =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isBool(v['done']);

const isDocCheckItem: Guard<DocCheckItem> = (v): v is DocCheckItem =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['group']) &&
  isStr(v['title']) &&
  (v['status'] === 'todo' ||
    v['status'] === 'in_progress' ||
    v['status'] === 'ready' ||
    v['status'] === 'submitted') &&
  isStr(v['windowHint']) &&
  isStr(v['validityHint']) &&
  (v['worldRule'] === 'both' || v['worldRule'] === 'world_b') &&
  isStr(v['note']);

const isLegend: Guard<LegendPassport> = (v): v is LegendPassport =>
  isObj(v) &&
  isStr(v['arch']) &&
  isStr(v['inc']) &&
  isStr(v['cicd']) &&
  isStr(v['load']) &&
  isStr(v['trick']);

const isCareer: Guard<CareerState> = (v): v is CareerState =>
  isObj(v) &&
  isStrArr(v['launchDone']) &&
  isStrArr(v['trapsDone']) &&
  isStrArr(v['whyDone']) &&
  isStr(v['channelsCheckedDay']) &&
  isStrArr(v['channelsCheckedIds']) &&
  isNum(v['ndflNetMonthly']);

const isJpStep: Guard<JpStep> = (v): v is JpStep =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['tag']) &&
  isNum(v['mins']) &&
  isBool(v['mobile']) &&
  isBool(v['done']) &&
  isStr(v['title']) &&
  isStr(v['guide']);

const isJpStage: Guard<JpStage> = (v): v is JpStage =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['code']) &&
  isStr(v['short']) &&
  isStr(v['date']) &&
  isNum(v['targetHours']) &&
  isStr(v['title']) &&
  isStr(v['summary']) &&
  Array.isArray(v['steps']) &&
  v['steps'].every(isJpStep);

const isJpVocab: Guard<JpVocabState> = (v): v is JpVocabState =>
  isObj(v) && isNum(v['words']) && isNum(v['kanji']) && isNum(v['baseMinutes']);

const isHabitItem: Guard<HabitItem> = (v): v is HabitItem =>
  isObj(v) && isStr(v['id']) && isStr(v['label']);

const isHabitItemList: Guard<readonly HabitItem[]> = (v): v is readonly HabitItem[] =>
  Array.isArray(v) && v.every(isHabitItem);

const isJpSessionType: Guard<JpSessionType> = (v): v is JpSessionType =>
  v === 'anki' || v === 'grammar' || v === 'reading' || v === 'listening';

const isDayMode: Guard<DayMode> = (v): v is DayMode =>
  v === 'normal' || v === 'shift' || v === 'low';

const isKanjiMark: Guard<KanjiMark> = (v): v is KanjiMark =>
  v === 'learning' || v === 'known';

const isPracticeCharStat: Guard<PracticeCharStat> = (v): v is PracticeCharStat =>
  isObj(v) &&
  isNum(v['attempts']) &&
  v['attempts'] >= 0 &&
  isNum(v['errors']) &&
  v['errors'] >= 0 &&
  isNum(v['lastScore']) &&
  v['lastScore'] >= 0 &&
  v['lastScore'] <= 100 &&
  isBool(v['hard']) &&
  isNum(v['updatedAt']);

const isLessonProgressEntry: Guard<LessonProgressEntry> = (v): v is LessonProgressEntry =>
  isObj(v) &&
  isStr(v['doneAt']) &&
  (v['quizScore'] === undefined || (isNum(v['quizScore']) && v['quizScore'] >= 0 && v['quizScore'] <= 100));

const isExamTrackId = (v: unknown): v is ExamTrackId =>
  v === 'jlpt_n5' || v === 'jlpt_n4' || v === 'jlpt_n3' || v === 'itpec_fe' || v === 'dotnet_check';

const isExamAttempt: Guard<ExamAttempt> = (v): v is ExamAttempt =>
  isObj(v) &&
  isStr(v['id']) &&
  isExamTrackId(v['track']) &&
  isStr(v['day']) &&
  isNum(v['score']) &&
  isNum(v['total']) &&
  v['total'] > 0 &&
  isBool(v['passed']);

const isMentorActionItem = (v: unknown): v is MentorActionItem =>
  isObj(v) &&
  isStr(v['title']) &&
  isNum(v['durationMin']) &&
  (v['timerMode'] === 'focus' || v['timerMode'] === 'jp' || v['timerMode'] === 'net') &&
  (v['section'] === '' ||
    v['section'] === 'finance' ||
    v['section'] === 'dotnet' ||
    v['section'] === 'japanese' ||
    v['section'] === 'projects' ||
    v['section'] === 'study');

const isMentorChatTurn: Guard<MentorChatTurn> = (v): v is MentorChatTurn =>
  isObj(v) &&
  isStr(v['id']) &&
  (v['role'] === 'user' || v['role'] === 'mentor') &&
  isStr(v['text']) &&
  isNum(v['at']) &&
  (v['headline'] === undefined || isStr(v['headline'])) &&
  (v['warning'] === undefined || isStr(v['warning'])) &&
  (v['followUp'] === undefined || isStr(v['followUp'])) &&
  (v['provider'] === undefined || isStr(v['provider'])) &&
  (v['model'] === undefined || isStr(v['model'])) &&
  (v['actions'] === undefined || (Array.isArray(v['actions']) && v['actions'].every(isMentorActionItem)));

const isStudyLedgerMode = (v: unknown): v is StudyLedgerMode =>
  v === 'jp' || v === 'net' || v === 'focus';

const isStudyLedgerSource = (v: unknown): v is StudyLedgerSource =>
  v === 'kana' ||
  v === 'writing' ||
  v === 'lesson' ||
  v === 'fsrs' ||
  v === 'code_review' ||
  v === 'lab' ||
  v === 'exam' ||
  v === 'sim' ||
  v === 'ai' ||
  v === 'timer' ||
  v === 'manual' ||
  v === 'other';

const isStudyLedgerEntry: Guard<StudyLedgerEntry> = (v): v is StudyLedgerEntry =>
  isObj(v) &&
  isStudyLedgerMode(v['mode']) &&
  isStudyLedgerSource(v['source']) &&
  isStr(v['label']) &&
  isNum(v['minutes']) &&
  v['minutes'] > 0 &&
  isNum(v['count']) &&
  v['count'] >= 1;

const isStudyLedgerDay: Guard<readonly StudyLedgerEntry[]> = (
  v,
): v is readonly StudyLedgerEntry[] => Array.isArray(v) && v.every(isStudyLedgerEntry);

const isMentorMemoryFact: Guard<MentorMemoryFact> = (v): v is MentorMemoryFact =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['text']) &&
  (v['source'] === 'auto' || v['source'] === 'user') &&
  isNum(v['createdAt']);

/* ---------- Чтение UiData из единого AppState ---------- */

/* ---------- Наложение актуальных текстов seed на сохранённый прогресс ----------
 * Сохранённые записи — полные копии seed на момент первого запуска. Чтобы правки текстов
 * в src/data/* доходили до пользователя, при чтении подставляем свежие тексты по id,
 * оставляя пользовательское состояние (done, SRS-поля, отредактированные гайды) нетронутым.
 * Новые этапы Мастер-плана (коды вне исторических 01–08) дописываются в конец.
 * Ключи и форма данных не меняются; в базу ничего не пишется до следующей правки.
 */
const LEGACY_PLAN_STAGE_CODES: ReadonlySet<string> = new Set(['01', '02', '03', '04', '05', '06', '07', '08']);

const SEED_PLAN_STAGES = new Map(DEFAULT_JP28_PROJECT_STAGES().map((st) => [st.code, st]));
const SEED_PLAN_STEPS = new Map(defaultPlanStages.flatMap((st) => st.steps.map((s) => [s.id, s] as const)));
const SEED_JP_STAGES = new Map(defaultJpStages.map((st) => [`jpst_${st.code}`, st]));
const SEED_JP_STEPS = new Map(defaultJpStages.flatMap((st) => st.steps.map((s) => [s.id, s] as const)));
const SEED_MILESTONES = new Map(defaultMilestones.map((m) => [m.id, m]));
const SEED_CARDS_BY_ID = new Map(DEFAULT_CARDS.map((c) => [c.id, c]));
const SEED_DEBTS = new Map(defaultDebts.map((d) => [d.id, d]));

const LEGACY_PLAN_GUIDE_MARKERS: readonly string[] = [
  '26 400 ₽',
  '4 100 ₽',
  '15–18 000 ₽',
  '~16 200 ₽',
  '@dotnet_jobs',
  'всего 45 мин/день = 5,25 ч/нед',
  'мобилке на Kotlin',
  'официальную справку о трудоустройстве',
  'переключи 3 утренних слота',
  'С твоей базой N3 до N2',
];

function shouldOverlayStepGuide(guide: string | undefined): boolean {
  if (guide === undefined || guide.trim() === '') return true;
  return LEGACY_PLAN_GUIDE_MARKERS.some((marker) => guide.includes(marker));
}

function DEFAULT_JP28_PROJECT_STAGES(): readonly ProjectStage[] {
  return DEFAULT_JP28_PROJECT.stages ?? [];
}

function overlayProject(p: Project): Project {
  if (p.id !== DEFAULT_JP28_PROJECT.id || !p.stages) return p;
  const stages = p.stages.map((st) => {
    const seed = SEED_PLAN_STAGES.get(st.code);
    const steps = st.steps.map((s) => {
      const seedStep = SEED_PLAN_STEPS.get(s.id);
      return seedStep
        ? {
            ...s,
            text: seedStep.title,
            tag: seedStep.tag,
            ...(shouldOverlayStepGuide(s.guide) ? { guide: seedStep.guide } : {}),
          }
        : s;
    });
    return seed ? { ...st, title: seed.title, summary: seed.summary, date: seed.date, unlockRule: seed.unlockRule, steps } : { ...st, steps };
  });
  const presentCodes = new Set(stages.map((st) => st.code));
  const added = DEFAULT_JP28_PROJECT_STAGES().filter((st) => !LEGACY_PLAN_STAGE_CODES.has(st.code) && !presentCodes.has(st.code));
  return { ...p, stages: added.length > 0 ? [...stages, ...added] : stages };
}

function overlayDebt(d: DebtItem): DebtItem {
  if (d.id === 'd5' && d.due === '2027-01-15' && d.title === 'Кредитка Т-Банк — полное закрытие') {
    const seed = SEED_DEBTS.get('d5');
    return {
      ...d,
      due: seed?.due ?? '2027-02-09',
      deadlineLabel: seed?.deadlineLabel ?? 'до 09.02.2027',
    };
  }
  if (
    (d.id === 'd6' || d.id === 'd7' || d.id === 'd8' || d.id === 'd9' || d.id === 'd10') &&
    d.title.includes('(досрочно в янв.)')
  ) {
    const seed = SEED_DEBTS.get(d.id);
    return seed ? { ...d, title: seed.title } : d;
  }
  return d;
}

function overlayJpStage(st: JpStage): JpStage {
  const seed = SEED_JP_STAGES.get(st.id);
  const steps = st.steps.map((s) => {
    const seedStep = SEED_JP_STEPS.get(s.id);
    return seedStep
      ? { ...s, title: seedStep.title, tag: seedStep.tag, mins: seedStep.mins, mobile: seedStep.mobile, guide: seedStep.guide, links: seedStep.links }
      : s;
  });
  return seed
    ? { ...st, short: seed.short, date: seed.date, targetHours: seed.targetHours, title: seed.title, summary: seed.summary, steps }
    : { ...st, steps };
}

function overlayMilestone(m: Milestone): Milestone {
  const seed = SEED_MILESTONES.get(m.id);
  return seed ? { ...m, title: seed.title } : m;
}

function overlayCard(c: Card): Card {
  const seed = SEED_CARDS_BY_ID.get(c.id);
  return seed && seed.deck === c.deck ? { ...c, front: seed.front, back: seed.back, block: seed.block } : c;
}

export function readUiData(state: AppState): UiData {
  return {
    tasks: readList(state, 'tasks', isTask),
    study: readList(state, 'study', isTask),
    studySubjects: readList(state, 'studySubjects', isStudySubject),
    projects: readList(state, 'projects', isProject).map(overlayProject),
    milestones: readList(state, 'milestones', isMilestone).map(overlayMilestone),
    notes: readList(state, 'notes', isNote),
    lists: readList(state, 'lists', isCustomList),
    cards: readList(state, 'cards', isCard).map(overlayCard),
    wishes: readList(state, 'wishes', isWish),
    inbox: readOne(state, 'inbox', isStr, ''),
    habitItems: readOne(state, 'habitItems', isHabitItemList, DEFAULT_HABIT_ITEMS),
    habits: readMap(state, 'habits', isStrArr),
    rhythmShiftDays: readMap(state, 'rhythmShiftDays', isBool),
    dayModes: readMap(state, 'dayModes', isDayMode),
    dotnetLabsDone: readMap(state, 'dotnetLabsDone', isBool),
    focus: readMap(state, 'focus', isNum),
    now: readOne(state, 'now', isNow, EMPTY_DATA.now),
    debts: readList(state, 'debts', isDebtItem)
      .map(overlayDebt)
      .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id)),
    bnplLocks: readOne(state, 'bnplLocks', isStrArr, []),
    sim: readOne(state, 'sim', isSimSettings, DEFAULT_SIM),
    codeReviewDone: readOne(state, 'codeReviewDone', isStrArr, []),
    codeReviewNotes: readMap(state, 'codeReviewNotes', isStr),
    unlockedStages: readOne(state, 'unlockedStages', isStrArr, []),
    crm: readList(state, 'crm', isCrmRow),
    techGaps: readList(state, 'techGaps', isTechGap),
    legend: readOne(state, 'legend', isLegend, defaultLegendPassport),
    career: readOne(state, 'career', isCareer, DEFAULT_CAREER),
    jpLog: readMap(state, 'jpLog', isNum),
    jpTypeLog: readMap(state, 'jpTypeLog', isJpSessionType),
    jpVocab: readOne(state, 'jpVocab', isJpVocab, DEFAULT_JP_VOCAB),
    jpStages: readList(state, 'jpStages', isJpStage).map(overlayJpStage),
    kanjiStatus: readMap(state, 'kanjiStatus', isKanjiMark),
    practiceStats: readMap(state, 'practiceStats', isPracticeCharStat),
    flashLog: readMap(state, 'flashLog', isNum),
    docChecklist: readList(state, 'docChecklist', isDocCheckItem),
    lessonProgress: readMap(state, 'lessonProgress', isLessonProgressEntry),
    examHistory: readList(state, 'examHistory', isExamAttempt),
    careerChecklist: readMap(state, 'careerChecklist', isBool),
    studyLedger: readMap(state, 'studyLedger', isStudyLedgerDay),
    mentorHistory: readList(state, 'mentorHistory', isMentorChatTurn),
    mentorMemories: readList(state, 'mentorMemories', isMentorMemoryFact),
  };
}

export function computeUiDiff<K extends keyof UiData>(
  state: AppState,
  key: K,
  value: UiData[K],
  by: string,
): DocRecord[] {
  switch (key) {
    case 'tasks':
      return diffList(state, 'tasks', value as UiData['tasks'], by);
    case 'study':
      return diffList(state, 'study', value as UiData['study'], by);
    case 'studySubjects':
      return diffList(state, 'studySubjects', value as UiData['studySubjects'], by);
    case 'projects':
      return diffList(state, 'projects', value as UiData['projects'], by);
    case 'milestones':
      return diffList(state, 'milestones', value as UiData['milestones'], by);
    case 'notes':
      return diffList(state, 'notes', value as UiData['notes'], by);
    case 'lists':
      return diffList(state, 'lists', value as UiData['lists'], by);
    case 'cards':
      return diffList(state, 'cards', value as UiData['cards'], by);
    case 'wishes':
      return diffList(state, 'wishes', value as UiData['wishes'], by);
    case 'inbox':
      return diffOne(state, 'inbox', value as UiData['inbox'], by);
    case 'habitItems':
      return diffOne(state, 'habitItems', value as UiData['habitItems'], by);
    case 'habits':
      return diffMap(state, 'habits', value as UiData['habits'], by);
    case 'rhythmShiftDays':
      return diffMap(state, 'rhythmShiftDays', value as UiData['rhythmShiftDays'], by);
    case 'dayModes':
      return diffMap(state, 'dayModes', value as UiData['dayModes'], by);
    case 'dotnetLabsDone':
      return diffMap(state, 'dotnetLabsDone', value as UiData['dotnetLabsDone'], by);
    case 'focus':
      return diffMap(state, 'focus', value as UiData['focus'], by);
    case 'now':
      return diffOne(state, 'now', value as UiData['now'], by);
    case 'debts':
      return diffList(state, 'debts', value as UiData['debts'], by);
    case 'bnplLocks':
      return diffOne(state, 'bnplLocks', value as UiData['bnplLocks'], by);
    case 'sim':
      return diffOne(state, 'sim', value as UiData['sim'], by);
    case 'codeReviewDone':
      return diffOne(state, 'codeReviewDone', value as UiData['codeReviewDone'], by);
    case 'codeReviewNotes':
      return diffMap(state, 'codeReviewNotes', value as UiData['codeReviewNotes'], by);
    case 'unlockedStages':
      return diffOne(state, 'unlockedStages', value as UiData['unlockedStages'], by);
    case 'crm':
      return diffList(state, 'crm', value as UiData['crm'], by);
    case 'techGaps':
      return diffList(state, 'techGaps', value as UiData['techGaps'], by);
    case 'legend':
      return diffOne(state, 'legend', value as UiData['legend'], by);
    case 'career':
      return diffOne(state, 'career', value as UiData['career'], by);
    case 'jpLog':
      return diffMap(state, 'jpLog', value as UiData['jpLog'], by);
    case 'jpTypeLog':
      return diffMap(state, 'jpTypeLog', value as UiData['jpTypeLog'], by);
    case 'jpVocab':
      return diffOne(state, 'jpVocab', value as UiData['jpVocab'], by);
    case 'jpStages':
      return diffList(state, 'jpStages', value as UiData['jpStages'], by);
    case 'kanjiStatus':
      return diffMap(state, 'kanjiStatus', value as UiData['kanjiStatus'], by);
    case 'practiceStats':
      return diffMap(state, 'practiceStats', value as UiData['practiceStats'], by);
    case 'flashLog':
      return diffMap(state, 'flashLog', value as UiData['flashLog'], by);
    case 'docChecklist':
      return diffList(state, 'docChecklist', value as UiData['docChecklist'], by);
    case 'lessonProgress':
      return diffMap(state, 'lessonProgress', value as UiData['lessonProgress'], by);
    case 'examHistory':
      return diffList(state, 'examHistory', value as UiData['examHistory'], by);
    case 'careerChecklist':
      return diffMap(state, 'careerChecklist', value as UiData['careerChecklist'], by);
    case 'studyLedger':
      return diffMap(state, 'studyLedger', value as UiData['studyLedger'], by);
    case 'mentorHistory':
      return diffList(state, 'mentorHistory', value as UiData['mentorHistory'], by);
    case 'mentorMemories':
      return diffList(state, 'mentorMemories', value as UiData['mentorMemories'], by);
  }
}

/* ---------- Миграция из старой локальной kv-базы и начальный seed ---------- */

const migrateLegacyKv: Migration = async (state) => {
  const out: DocRecord[] = [];
  const by = deviceId();

  const takeList = async <T extends { readonly id: string }>(
    col: string,
    guard: Guard<T>,
  ): Promise<void> => {
    if (colDocs(state, col).length > 0) return;
    const raw = await kvGet(col).catch(() => undefined);
    if (Array.isArray(raw) && raw.length > 0 && raw.every(guard)) {
      out.push(...diffList(state, col, raw, by));
    }
  };

  await takeList('tasks', isTask);
  await takeList('study', isTask);
  await takeList('projects', isProject);
  await takeList('notes', isNote);
  await takeList('wishes', isWish);

  if (colDocs(state, 'cards').length === 0) {
    const rawCards = await kvGet('cards').catch(() => undefined);
    if (Array.isArray(rawCards) && rawCards.every(isCard)) {
      const userCards = rawCards.filter((c) => !c.id.startsWith('seed_net_'));
      if (userCards.length > 0) out.push(...diffList(state, 'cards', userCards, by));
    }
  }

  if (colDocs(state, 'inbox').length === 0) {
    const rawInbox = await kvGet('inbox').catch(() => undefined);
    if (isStr(rawInbox) && rawInbox.trim() !== '') {
      out.push(...diffOne(state, 'inbox', rawInbox, by));
    }
  }

  if (colDocs(state, 'habits').length === 0) {
    const rawHabits = await kvGet('habits').catch(() => undefined);
    if (isObj(rawHabits)) {
      const clean: Record<string, readonly string[]> = {};
      for (const [k, v] of Object.entries(rawHabits)) if (isStrArr(v)) clean[k] = v;
      if (Object.keys(clean).length > 0) out.push(...diffMap(state, 'habits', clean, by));
    }
  }

  if (colDocs(state, 'focus').length === 0) {
    const rawFocus = await kvGet('focus').catch(() => undefined);
    if (isObj(rawFocus)) {
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawFocus)) if (isNum(v)) clean[k] = v;
      if (Object.keys(clean).length > 0) out.push(...diffMap(state, 'focus', clean, by));
    }
  }

  if (colDocs(state, 'now').length === 0) {
    const rawNow = await kvGet('now').catch(() => undefined);
    if (isNow(rawNow)) out.push(...diffOne(state, 'now', rawNow, by));
  }

  return out;
};

const seedAllCollections: Migration = async (state) => {
  const by = 'seed';
  return [
    ...seedList(state, 'cards', DEFAULT_CARDS, by),
    ...seedList(state, 'debts', defaultDebts, by),
    ...seedList(state, 'studySubjects', DEFAULT_STUDY_SUBJECTS, by),
    ...seedList(state, 'study', DEFAULT_STUDY_TASKS, by),
    ...seedList(state, 'projects', [DEFAULT_JP28_PROJECT], by),
    ...seedList(state, 'milestones', defaultMilestones, by),
    ...seedList(state, 'lists', DEFAULT_LISTS, by),
    ...seedList(state, 'techGaps', defaultTechGaps, by),
    ...seedList(state, 'jpStages', DEFAULT_JP_STAGES, by),
    ...seedList(state, 'docChecklist', DOC_CHECKLIST_SEED, by),
    ...seedOne(state, 'legend', defaultLegendPassport, by),
    ...seedOne(state, 'career', DEFAULT_CAREER, by),
    ...seedOne(state, 'sim', DEFAULT_SIM, by),
    ...seedOne(state, 'jpVocab', DEFAULT_JP_VOCAB, by),
    ...seedOne(state, 'habitItems', DEFAULT_HABIT_ITEMS, by),
  ];
};

export const UI_MIGRATIONS: readonly Migration[] = [migrateLegacyKv, seedAllCollections];

function resolveNext<T>(next: T | ((prev: T) => T), prev: T): T {
  return typeof next === 'function' ? (next as (prev: T) => T)(prev) : next;
}

/** Единый реактивный хук поверх live AppState (все правки идут в IndexedDB + Gist-автосинк). */
export function useUiData(): UiApi | null {
  const state = useLiveState();

  const data = useMemo(() => (state === null ? null : readUiData(state)), [state]);

  const set = useCallback<Setter>((key, next) => {
    const curState = getState();
    if (curState === null) return;
    const curData = readUiData(curState);
    const nextVal = resolveNext<UiData[typeof key]>(next, curData[key]);
    const records = computeUiDiff(curState, key, nextVal, deviceId());
    if (records.length > 0) void putDocs(records).catch(() => undefined);
  }, []);

  return useMemo(() => (data === null ? null : { data, set }), [data, set]);
}

/* ---------- Выборки и живые счётчики для главной ---------- */

export function openTasksSorted(tasks: readonly Task[]): Task[] {
  return tasks
    .filter((t) => !t.done)
    .sort((a, b) => (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99'));
}

/** Сначала карточки к повтору по SRS (nextReviewAt/due <= today) или невыученные с наименьшим числом показов. */
export function pickCard(cards: readonly Card[], today?: Ymd): Card | null {
  const dueOf = (c: Card): Ymd | null => c.nextReviewAt ?? c.due ?? null;
  const duePool =
    today !== undefined
      ? cards.filter((c) => {
          const d = dueOf(c);
          return !c.known || (d !== null && d <= today);
        })
      : cards.filter((c) => !c.known);
  const source = duePool.length > 0 ? duePool : cards;
  let best: Card | null = null;
  for (const card of source) {
    if (best === null) {
      best = card;
      continue;
    }
    const bestDue = dueOf(best);
    const cardDue = dueOf(card);
    if (today !== undefined) {
      const bestReady = !best.known || (bestDue !== null && bestDue <= today) ? 0 : 1;
      const cardReady = !card.known || (cardDue !== null && cardDue <= today) ? 0 : 1;
      if (cardReady !== bestReady) {
        if (cardReady < bestReady) best = card;
        continue;
      }
    }
    const bestKnown = best.known ? 1 : 0;
    const cardKnown = card.known ? 1 : 0;
    if (cardKnown !== bestKnown) {
      if (cardKnown < bestKnown) best = card;
      continue;
    }
    if (card.seen < best.seen) best = card;
  }
  return best;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function totalJpHours(data: UiData): number {
  const logMinutes = Object.values(data.jpLog).reduce((sum, m) => sum + (Number.isFinite(m) ? m : 0), 0);
  const totalMins = Math.max(0, data.jpVocab.baseMinutes + logMinutes);
  return Math.round((totalMins / 60) * 10) / 10;
}

export function projectStepsCount(p: Project): { readonly done: number; readonly total: number } {
  const stageSteps = (p.stages ?? []).flatMap((s) => s.steps);
  const all = [...stageSteps, ...p.steps];
  return {
    done: all.filter((s) => s.done).length,
    total: all.length,
  };
}

export function buildCounters(data: UiData, financeLabel: string): Record<SectionId, string> {
  const netCards = data.cards.filter((c) => c.deck === 'net');
  const netKnown = netCards.filter((c) => c.known).length;
  const crIds = new Set(data.codeReviewDone);
  const crDone = codeReviewCases.filter((c) => crIds.has(c.id)).length;
  const launchIds = new Set(data.career.launchDone);
  const launchDone = CAREER_LAUNCH_STEPS.filter((s) => launchIds.has(s.id)).length;

  const jpHrs = totalJpHours(data);
  const jpStepsAll = data.jpStages.flatMap((s) => s.steps);
  const jpStepsDone = jpStepsAll.filter((s) => s.done).length;

  const activeProjects = data.projects.filter((p) => !p.archived);
  const pCounts = activeProjects.reduce(
    (acc, p) => {
      const c = projectStepsCount(p);
      return { done: acc.done + c.done, total: acc.total + c.total };
    },
    { done: 0, total: 0 },
  );
  const milestonesDone = data.milestones.filter((m) => m.done).length;

  const studyOpen = data.study.filter((t) => !t.done).length;
  const studyDone = data.study.length - studyOpen;

  const activeNotes = data.notes.filter((n) => !n.archived);
  const activeLists = data.lists.filter((l) => !l.archived);

  return {
    finance: financeLabel,
    dotnet: `${netKnown}/${netCards.length} карт · CR ${crDone}/${codeReviewCases.length} · штаб ${launchDone}/${CAREER_LAUNCH_STEPS.length}`,
    japanese: `${jpHrs} ч / 950 ч · шаги ${jpStepsDone}/${jpStepsAll.length} · ${data.jpVocab.words} сл.`,
    projects: `${pCounts.done}/${pCounts.total} шагов · вехи ${milestonesDone}/${data.milestones.length}`,
    study: `${data.studySubjects.length} курса · ${studyOpen} в работе · ${studyDone} сдано`,
    archive: `${activeLists.length} ${plural(activeLists.length, 'список', 'списка', 'списков')} · ${activeNotes.length} ${plural(activeNotes.length, 'заметка', 'заметки', 'заметок')}`,
  };
}
