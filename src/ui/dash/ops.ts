import type { FlashcardBlockId } from '../../data/dotnet';
import type { LegendPassport } from '../../data/career';
import { parseJpAnkiDeck, parseNetAnkiDeck } from './ankiImport';
import { matchCoreHabit } from './data';
import type {
  Card,
  CareerState,
  CrmRow,
  CrmStage,
  DeckId,
  DocGroupId,
  DocStatus,
  ExamTrackId,
  HabitItem,
  CoreHabit,
  JpSessionType,
  JpVocabState,
  Note,
  NowState,
  Project,
  Setter,
  SimSettings,
  StudyLedgerEntry,
  StudyLedgerMode,
  StudyLedgerSource,
  StudySubject,
  Task,
} from './data';
import { toYmd, addDays } from './dates';
import { scheduleFsrs, type FsrsGrade } from './fsrs';
import type { Ymd } from './model';

export type TaskList = 'tasks' | 'study';

/** Уникальный id. randomUUID есть только в защищённом контексте, поэтому запасной вариант для http по IP. */
export function newId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${uuid}`;
}

/* ---------- задачи ---------- */

export function addTask(
  set: Setter,
  list: TaskList,
  text: string,
  due: Ymd | null,
  subjectId?: string,
): void {
  const clean = text.trim();
  if (clean === '') return;
  const task: Task = {
    id: newId('task'),
    text: clean,
    done: false,
    due,
    ...(subjectId !== undefined ? { subjectId } : {}),
  };
  set(list, (prev) => [...prev, task]);
}

export function addTaskReturningId(
  set: Setter,
  list: TaskList,
  text: string,
  due: Ymd | null,
  subjectId?: string,
): string {
  const clean = text.trim();
  if (clean === '') return '';
  const id = newId('task');
  const task: Task = {
    id,
    text: clean,
    done: false,
    due,
    ...(subjectId !== undefined ? { subjectId } : {}),
  };
  set(list, (prev) => [...prev, task]);
  return id;
}

export function toggleTask(set: Setter, list: TaskList, id: string): void {
  set(list, (prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
}

export function updateTask(
  set: Setter,
  list: TaskList,
  id: string,
  patch: Partial<Pick<Task, 'text' | 'due' | 'subjectId'>>,
): void {
  set(list, (prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
}

export function removeTask(set: Setter, list: TaskList, id: string): void {
  set(list, (prev) => prev.filter((t) => t.id !== id));
  if (list === 'tasks') {
    set('now', (prev) => (prev.pinned === id ? { ...prev, pinned: null } : prev));
  }
}

/* ---------- предметы учёбы ---------- */

export function addSubject(set: Setter, title: string, tag: string, note: string): string {
  const clean = title.trim();
  if (clean === '') return '';
  const id = newId('subj');
  const item: StudySubject = {
    id,
    title: clean,
    tag: tag.trim() || 'КУРС',
    note: note.trim(),
  };
  set('studySubjects', (prev) => [...prev, item]);
  return id;
}

export function updateSubject(
  set: Setter,
  id: string,
  patch: Partial<Omit<StudySubject, 'id'>>,
): void {
  set('studySubjects', (prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

export function removeSubject(set: Setter, id: string): void {
  set('studySubjects', (prev) => prev.filter((s) => s.id !== id));
  set('study', (prev) =>
    prev.map((t) => (t.subjectId === id ? { ...t, subjectId: undefined } : t)),
  );
}

/* ---------- блокнот ---------- */

export function appendInbox(set: Setter, text: string): void {
  const clean = text.trim();
  if (clean === '') return;
  set('inbox', (prev) => (prev.trim() === '' ? clean : `${prev.replace(/\s+$/, '')}\n${clean}`));
}

/* ---------- хотелки ---------- */

export function addWish(set: Setter, text: string, priceText: string): string {
  const clean = text.trim();
  if (clean === '') return '';
  const id = newId('wish');
  set('wishes', (prev) => [
    ...prev,
    { id, text: clean, priceText: priceText.trim(), startedAt: Date.now() },
  ]);
  return id;
}

export function removeWish(set: Setter, id: string): void {
  set('wishes', (prev) => prev.filter((w) => w.id !== id));
}

/* ---------- ритм дня, фокус и часы японского ---------- */

const KEEP_DAYS = 1095;

export function addHabitItem(set: Setter, label: string): string {
  const clean = label.trim();
  if (clean === '') return '';
  const id = newId('hb');
  set('habitItems', (prev) => [...prev, { id, label: clean }]);
  return id;
}

export function renameHabitItem(set: Setter, id: string, label: string): void {
  const clean = label.trim();
  if (clean === '') return;
  set('habitItems', (prev) =>
    prev.map((h) => (h.id === id ? { ...h, label: clean } : h)),
  );
}

export function removeHabitItem(set: Setter, id: string): void {
  set('habitItems', (prev) => prev.filter((h) => h.id !== id));
}

export function moveHabitItem(set: Setter, id: string, dir: -1 | 1): void {
  set('habitItems', (prev) => {
    const idx = prev.findIndex((h) => h.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= prev.length) return prev;
    const copy: HabitItem[] = [...prev];
    const a = copy[idx]!;
    const b = copy[target]!;
    copy[idx] = b;
    copy[target] = a;
    return copy;
  });
}

export function markHabitDone(set: Setter, today: Ymd, id: string): void {
  set('habits', (prev) => {
    const list = prev[today] ?? [];
    if (list.includes(id)) return prev;
    return { ...prev, [today]: [...list, id] };
  });
}

function markCoreHabitDone(set: Setter, today: Ymd, core: CoreHabit, items?: readonly HabitItem[]): void {
  const match = items?.find((item) => matchCoreHabit(item) === core);
  markHabitDone(set, today, match?.id ?? core);
}

export function toggleHabit(set: Setter, today: Ymd, id: string, day: Ymd = today): void {
  if (day > today) return;
  set('habits', (prev) => {
    const list = prev[day] ?? [];
    const nextList = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    const cutoff = addDays(today, -KEEP_DAYS);
    const kept: Record<string, readonly string[]> = {};
    for (const [loggedDay, ids] of Object.entries(prev)) {
      if (loggedDay >= cutoff) kept[loggedDay] = ids;
    }
    kept[day] = nextList;
    return kept;
  });
}

const KEEP_LEDGER_DAYS = 60;

function defaultLedgerLabel(mode: StudyLedgerMode, source: StudyLedgerSource): string {
  switch (source) {
    case 'kana':
      return 'Азбука';
    case 'writing':
      return 'Прописи';
    case 'lesson':
      return mode === 'jp' ? 'Курс JP' : 'Академия .NET';
    case 'fsrs':
      return 'Карточки FSRS';
    case 'code_review':
      return 'Code Review';
    case 'lab':
      return 'Лаба / Практика';
    case 'exam':
      return 'Экзамен JLPT';
    case 'sim':
      return 'Симулятор';
    case 'ai':
      return mode === 'jp' ? 'Сэнсэй AI' : 'AI-разбор';
    case 'timer':
      return mode === 'jp' ? 'Таймер JP' : mode === 'net' ? 'Таймер .NET' : 'Таймер фокуса';
    case 'manual':
      return 'Ручной лог';
    default:
      return mode === 'jp' ? 'Занятие JP' : mode === 'net' ? 'Занятие .NET' : 'Фокус';
  }
}

export function appendStudyLedger(
  set: Setter,
  day: Ymd,
  entry: {
    readonly mode: StudyLedgerMode;
    readonly source: StudyLedgerSource;
    readonly label?: string;
    readonly minutes: number;
  },
): void {
  const delta = Math.round(entry.minutes);
  if (!Number.isFinite(delta) || delta === 0) return;
  const label = (entry.label?.trim() || defaultLedgerLabel(entry.mode, entry.source));
  set('studyLedger', (prev) => {
    const cutoff = addDays(day, -KEEP_LEDGER_DAYS);
    const kept: Record<string, readonly StudyLedgerEntry[]> = {};
    for (const [k, list] of Object.entries(prev)) {
      if (k >= cutoff && list.length > 0) kept[k] = list;
    }
    const existing = kept[day] ?? [];
    const idx = existing.findIndex(
      (it) => it.mode === entry.mode && it.source === entry.source && it.label === label,
    );
    let nextDay: StudyLedgerEntry[];
    if (delta > 0) {
      if (idx >= 0) {
        const cur = existing[idx]!;
        nextDay = existing.map((it, i) =>
          i === idx
            ? { ...cur, minutes: cur.minutes + delta, count: cur.count + 1 }
            : it,
        );
      } else {
        nextDay = [
          ...existing,
          { mode: entry.mode, source: entry.source, label, minutes: delta, count: 1 },
        ];
      }
    } else {
      const targetIdx =
        idx >= 0
          ? idx
          : existing.findIndex((it) => it.mode === entry.mode && it.source === entry.source);
      if (targetIdx < 0) return prev;
      const cur = existing[targetIdx]!;
      const nextMins = cur.minutes + delta;
      if (nextMins <= 0) {
        nextDay = existing.filter((_, i) => i !== targetIdx);
      } else {
        nextDay = existing.map((it, i) =>
          i === targetIdx ? { ...cur, minutes: nextMins } : it,
        );
      }
    }
    if (nextDay.length === 0) {
      delete kept[day];
    } else {
      kept[day] = nextDay;
    }
    return kept;
  });
}

export function addFocus(
  set: Setter,
  today: Ymd,
  minutes: number,
  mode: 'focus' | 'jp' | 'net' = 'focus',
  habitItems?: readonly HabitItem[],
  jpSessionType?: JpSessionType,
): void {
  const cleanMin = Math.round(minutes);
  if (!Number.isFinite(cleanMin) || cleanMin <= 0) return;
  set('focus', (prev) => ({ ...prev, [today]: (prev[today] ?? 0) + cleanMin }));
  if (mode === 'jp') {
    addJpMinutes(set, today, cleanMin, jpSessionType, habitItems, true);
  } else if (mode === 'net') {
    markCoreHabitDone(set, today, 'code', habitItems);
  }
  appendStudyLedger(set, today, {
    mode,
    source: 'timer',
    minutes: cleanMin,
  });
}

export interface StudyActivityCredit {
  readonly minutes: number;
  readonly mode: 'focus' | 'jp' | 'net';
  readonly jpSessionType?: JpSessionType;
  readonly coreHabit?: CoreHabit;
  readonly habitItems?: readonly HabitItem[];
  readonly source?: StudyLedgerSource;
  readonly label?: string;
}

/**
 * Единая точка авто-учёта времени и привычек для всех учебных активностей
 * (таймер, прописи, уроки Академий, лабы, экзамены, FSRS, Live Code Review, AI-тренеры).
 */
export function recordStudyActivity(
  set: Setter,
  today: Ymd,
  activity: StudyActivityCredit,
): number {
  const cleanMin = Math.round(activity.minutes);
  if (!Number.isFinite(cleanMin) || cleanMin <= 0) return 0;
  set('focus', (prev) => ({ ...prev, [today]: (prev[today] ?? 0) + cleanMin }));
  if (activity.mode === 'jp') {
    addJpMinutes(set, today, cleanMin, activity.jpSessionType, activity.habitItems, true);
  }
  if (activity.coreHabit !== undefined) {
    markCoreHabitDone(set, today, activity.coreHabit, activity.habitItems);
  } else if (activity.mode === 'net') {
    markCoreHabitDone(set, today, 'net', activity.habitItems);
  }
  appendStudyLedger(set, today, {
    mode: activity.mode,
    source: activity.source ?? 'other',
    label: activity.label,
    minutes: cleanMin,
  });
  return cleanMin;
}

export function addJpMinutes(
  set: Setter,
  day: Ymd,
  deltaMinutes: number,
  sessionType?: JpSessionType,
  habitItems?: readonly HabitItem[],
  skipLedger = false,
): void {
  if (!Number.isFinite(deltaMinutes) || deltaMinutes === 0) return;
  const rounded = Math.round(deltaMinutes);
  set('jpLog', (prev) => {
    const nextVal = Math.max(0, (prev[day] ?? 0) + rounded);
    const copy: Record<string, number> = { ...prev };
    if (nextVal === 0) delete copy[day];
    else copy[day] = nextVal;
    return copy;
  });
  if (sessionType !== undefined && rounded > 0) {
    set('jpTypeLog', (prev) => ({ ...prev, [day]: sessionType }));
  }
  if (rounded > 0) markCoreHabitDone(set, day, 'jp', habitItems);
  if (!skipLedger) {
    appendStudyLedger(set, day, {
      mode: 'jp',
      source: 'manual',
      label: 'Ручной лог',
      minutes: rounded,
    });
  }
}

export function setJpSessionType(set: Setter, day: Ymd, sessionType: JpSessionType): void {
  set('jpTypeLog', (prev) => ({ ...prev, [day]: sessionType }));
}

export function patchJpVocab(set: Setter, patch: Partial<JpVocabState>): void {
  set('jpVocab', (prev) => ({
    words: Math.max(0, patch.words ?? prev.words),
    kanji: Math.max(0, patch.kanji ?? prev.kanji),
    baseMinutes: Math.max(0, patch.baseMinutes ?? prev.baseMinutes),
  }));
}

export function bumpJpVocab(
  set: Setter,
  field: 'words' | 'kanji',
  delta: number,
): void {
  set('jpVocab', (prev) => ({
    ...prev,
    [field]: Math.max(0, prev[field] + delta),
  }));
}

function setJpStepDone(set: Setter, stepId: string, done: boolean): void {
  set('jpStages', (prev) => {
    let changed = false;
    const next = prev.map((st) => {
      if (!st.steps.some((s) => s.id === stepId)) return st;
      return {
        ...st,
        steps: st.steps.map((s) => {
          if (s.id !== stepId || s.done === done) return s;
          changed = true;
          return { ...s, done };
        }),
      };
    });
    return changed ? next : prev;
  });
}

function setMasterStepDone(set: Setter, stepId: string, done: boolean): void {
  set('projects', (prev) => {
    let changed = false;
    const next = prev.map((p) => {
      if (p.id !== 'proj_jp28_master' || !p.stages) return p;
      const stages = p.stages.map((st) => {
        if (!st.steps.some((s) => s.id === stepId)) return st;
        return {
          ...st,
          steps: st.steps.map((s) => {
            if (s.id !== stepId || s.done === done) return s;
            changed = true;
            return { ...s, done };
          }),
        };
      });
      return changed ? { ...p, stages } : p;
    });
    return changed ? next : prev;
  });
}

function setMilestoneDone(set: Setter, milestoneId: string, done: boolean, today: Ymd): void {
  set('milestones', (prev) => {
    let changed = false;
    const next = prev.map((m) => {
      if (m.id !== milestoneId || m.done === done) return m;
      changed = true;
      return { ...m, done, date: done ? today : '' };
    });
    return changed ? next : prev;
  });
}

export function toggleJpStep(
  set: Setter,
  stageId: string,
  stepId: string,
  today?: Ymd,
): void {
  let nextDone: boolean | null = null;
  set('jpStages', (prev) =>
    prev.map((st) =>
      st.id === stageId
        ? {
            ...st,
            steps: st.steps.map((s) => {
              if (s.id !== stepId) return s;
              nextDone = !s.done;
              return { ...s, done: nextDone };
            }),
          }
        : st,
    ),
  );
  if (nextDone !== null) {
    const syncDate = today ?? toYmd(new Date());
    if (stepId === 'jp2_8') {
      setMilestoneDone(set, 'm5', nextDone, syncDate);
      setMasterStepDone(set, 's3_5', nextDone);
    } else if (stepId === 'jp3_8') {
      setMilestoneDone(set, 'm6', nextDone, syncDate);
      setMasterStepDone(set, 's4_1', nextDone);
    } else if (stepId === 'jp4_7') {
      setMasterStepDone(set, 's7_1', nextDone);
    }
  }
}

export function addJpStep(
  set: Setter,
  stageId: string,
  title: string,
  tag: string,
  mins: number,
  guide: string,
): void {
  const clean = title.trim();
  if (clean === '') return;
  set('jpStages', (prev) =>
    prev.map((st) =>
      st.id === stageId
        ? {
            ...st,
            steps: [
              ...st.steps,
              {
                id: newId('jps'),
                tag: tag.trim() || 'ШАГ',
                mins: Math.max(5, mins || 30),
                mobile: true,
                done: false,
                title: clean,
                guide: guide.trim(),
              },
            ],
          }
        : st,
    ),
  );
}

export function patchNow(set: Setter, patch: Partial<NowState>): void {
  set('now', (prev) => ({ ...prev, ...patch }));
}

export function startNowTimer(
  set: Setter,
  minutes: number,
  mode: 'focus' | 'jp' | 'net' = 'focus',
): void {
  const totalMs = Math.max(1, Math.round(minutes)) * 60_000;
  patchNow(set, { timer: { endsAt: Date.now() + totalMs, totalMs, mode } });
}

/* ---------- карточки и FSRS-lite ---------- */

export function addCard(
  set: Setter,
  deck: DeckId,
  front: string,
  back: string,
  block?: FlashcardBlockId,
  due: Ymd | null = null,
): string {
  const f = front.trim();
  const b = back.trim();
  if (f === '' || b === '') return '';
  const id = newId('card');
  const card: Card = {
    id,
    deck,
    ...(block !== undefined ? { block } : {}),
    front: f,
    back: b,
    known: false,
    seen: 0,
    box: 0,
    due,
    nextReviewAt: due,
  };
  set('cards', (prev) => [...prev, card]);
  return id;
}

/** Пакетная вставка карточек в FSRS с дедупликацией по лицевой стороне в пределах колоды. */
export function upsertFsrsCardsBatch(
  set: Setter,
  deck: DeckId,
  items: readonly { readonly front: string; readonly back: string; readonly block?: FlashcardBlockId }[],
  today: Ymd,
): number {
  const clean = items
    .map((it) => ({ front: it.front.trim(), back: it.back.trim(), block: it.block }))
    .filter((it) => it.front !== '' && it.back !== '');
  if (clean.length === 0) return 0;
  let added = 0;
  set('cards', (prev) => {
    const existing = new Set(
      prev.filter((c) => c.deck === deck).map((c) => c.front.trim().toLowerCase()),
    );
    const fresh: Card[] = [];
    for (const it of clean) {
      const key = it.front.toLowerCase();
      if (existing.has(key)) continue;
      existing.add(key);
      fresh.push({
        id: newId('card'),
        deck,
        ...(it.block !== undefined ? { block: it.block } : {}),
        front: it.front,
        back: it.back,
        known: false,
        seen: 0,
        box: 0,
        due: today,
        nextReviewAt: today,
      });
    }
    added = fresh.length;
    return fresh.length === 0 ? prev : [...prev, ...fresh];
  });
  return added;
}

/** Импорт пачки строк или Anki `.tsv`/`.txt` (`\t` или `|`, `Блок(1..9) | Вопрос | Ответ` или `Вопрос | Ответ`). */
export function importNetCards(
  set: Setter,
  rawText: string,
  defaultBlock: FlashcardBlockId = 1,
): number {
  const parsed = parseNetAnkiDeck(rawText, defaultBlock);
  if (parsed.length === 0) return 0;
  const toAdd: Card[] = parsed.map((p) => ({
    id: newId('card'),
    deck: 'net',
    block: p.block,
    front: p.front,
    back: p.back,
    known: false,
    seen: 0,
    box: 0,
    due: null,
  }));
  let added = 0;
  set('cards', (prev) => {
    const existing = new Set(prev.map((c) => c.front.trim().toLowerCase()));
    const fresh: Card[] = [];
    for (const c of toAdd) {
      const key = c.front.trim().toLowerCase();
      if (!existing.has(key)) {
        existing.add(key);
        fresh.push(c);
      }
    }
    added = fresh.length;
    return fresh.length === 0 ? prev : [...prev, ...fresh];
  });
  return added;
}

export function removeCard(set: Setter, id: string): void {
  set('cards', (prev) => prev.filter((c) => c.id !== id));
}

export function toggleKnown(set: Setter, id: string): void {
  set('cards', (prev) => prev.map((c) => (c.id === id ? { ...c, known: !c.known } : c)));
}

/** Импорт японских карточек из строк или Anki `.tsv`/`.txt` (`\t`, `|` или `::`, по одной на строку). */
export function importJpCards(set: Setter, rawText: string): number {
  const parsed = parseJpAnkiDeck(rawText);
  if (parsed.length === 0) return 0;
  const toAdd: Card[] = parsed.map((p) => ({
    id: newId('card'),
    deck: 'jp',
    front: p.front,
    back: p.back,
    known: false,
    seen: 0,
    box: 0,
    due: null,
    nextReviewAt: null,
  }));
  let added = 0;
  set('cards', (prev) => {
    const existing = new Set(
      prev.filter((c) => c.deck === 'jp').map((c) => c.front.trim().toLowerCase()),
    );
    const fresh: Card[] = [];
    for (const c of toAdd) {
      const key = c.front.trim().toLowerCase();
      if (!existing.has(key)) {
        existing.add(key);
        fresh.push(c);
      }
    }
    added = fresh.length;
    return fresh.length === 0 ? prev : [...prev, ...fresh];
  });
  return added;
}

export type SrsGrade = FsrsGrade;

/** Единая адаптивная оценка FSRS-lite (4 кнопки: Снова / Трудно / Хорошо / Легко) + авто-трекинг TechGap. */
export function gradeCardSrs(
  set: Setter,
  id: string,
  grade: SrsGrade,
  today: Ymd,
  habitItems?: readonly HabitItem[],
): void {
  let answeredDeck: DeckId | null = null;
  const known = grade !== 'again';
  set('cards', (prev) =>
    prev.map((c) => {
      if (c.id !== id) return c;
      answeredDeck = c.deck;
      const res = scheduleFsrs(
        {
          box: c.box ?? 0,
          seen: c.seen,
          known: c.known,
          due: c.nextReviewAt ?? c.due ?? undefined,
          fsrs: c.fsrs,
        },
        grade,
        today,
      );
      return {
        ...c,
        known: res.known,
        seen: c.seen + 1,
        box: res.box,
        due: res.due,
        nextReviewAt: res.due,
        fsrs: res.fsrs,
      };
    }),
  );
  let nextFlashCount = 0;
  set('flashLog', (prev) => {
    nextFlashCount = (prev[today] ?? 0) + 1;
    return { ...prev, [today]: nextFlashCount };
  });
  if (known) {
    set('techGaps', (prev) => {
      let touched = false;
      const next = prev.map((g) => {
        if (g.linkedCardId !== id) return g;
        touched = true;
        return { ...g, successReviews: (g.successReviews ?? 0) + 1 };
      });
      return touched ? next : prev;
    });
  }
  if (answeredDeck !== null) {
    const core: CoreHabit = answeredDeck === 'net' ? 'net' : 'jp';
    markCoreHabitDone(set, today, core, habitItems);
    // ~30 сек/карточка: мгновенный +1 мин с 1-й карты и далее каждые 2 карты (10 карт = +5 мин)
    if (nextFlashCount % 2 === 1) {
      recordStudyActivity(set, today, {
        minutes: 1,
        mode: answeredDeck === 'jp' ? 'jp' : 'net',
        jpSessionType: answeredDeck === 'jp' ? 'anki' : undefined,
        coreHabit: core,
        habitItems,
        source: 'fsrs',
        label: 'Карточки FSRS',
      });
    }
  }
}

/** Бинарная обёртка (Знаю = good / Повтор = again) поверх FSRS-lite. */
export function answerCard(
  set: Setter,
  id: string,
  known: boolean,
  today?: Ymd,
  habitItems?: readonly HabitItem[],
): void {
  const effectiveToday = today ?? toYmd(new Date());
  if (today !== undefined) {
    gradeCardSrs(set, id, known ? 'good' : 'again', today, habitItems);
    return;
  }
  set('cards', (prev) =>
    prev.map((c) => {
      if (c.id !== id) return c;
      const res = scheduleFsrs(
        {
          box: c.box ?? 0,
          seen: c.seen,
          known: c.known,
          due: c.nextReviewAt ?? c.due ?? undefined,
          fsrs: c.fsrs,
        },
        known ? 'good' : 'again',
        effectiveToday,
      );
      return {
        ...c,
        known: res.known,
        seen: c.seen + 1,
        box: res.box,
        due: c.due ?? null,
        nextReviewAt: c.nextReviewAt ?? null,
        fsrs: res.fsrs,
      };
    }),
  );
}

/** Проверяет наличие системного голоса `ja-JP` (полезно перед режимом «Аудио-квиз» в офлайне). */
export function hasJapaneseVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return true; // голоса подгружаются асинхронно — не блокируем заранее
    return voices.some((v) => v.lang.toLowerCase().startsWith('ja'));
  } catch {
    return false;
  }
}

/** Озвучка японского слова через Web Speech API (lang = 'ja-JP'). */
export function speakJapanese(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const clean = text.replace(/\[.*?\]|\(.*?\)|〜|～/g, '').trim();
  if (clean === '') return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'ja-JP';
    utter.rate = 0.92;
    const voices = window.speechSynthesis.getVoices();
    const jpVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
    if (jpVoice !== undefined) utter.voice = jpVoice;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

/** Для грамматических шаблонов (`〜`) и одиночных кандзи старается озвучить чтение каной из `back`. */
export function speakJapaneseCard(front: string, back: string): boolean {
  const needsReading = /[〜～]/.test(front) || front.trim().length <= 1;
  if (needsReading) {
    const kanaMatch = back.match(/[\u3040-\u309f\u30a0-\u30ffー]+/);
    if (kanaMatch?.[0]) return speakJapanese(kanaMatch[0]);
  }
  return speakJapanese(front);
}

/* ---------- Финансы: график долгов, замки, симулятор ---------- */

export function sortDebtsByDue<T extends { readonly id: string; readonly due: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
}

export function addDebtScheduleItem(
  set: Setter,
  title: string,
  due: Ymd,
  amtMinor: number,
): void {
  const clean = title.trim();
  if (clean === '' || amtMinor <= 0) return;
  const parts = due.split('-');
  const deadlineLabel =
    parts.length === 3 ? `до ${parts[2]}.${parts[1]}.${parts[0]}` : `до ${due}`;
  set('debts', (prev) =>
    sortDebtsByDue([
      ...prev,
      { id: newId('debt'), title: clean, deadlineLabel, due, amtMinor, paid: false },
    ]),
  );
}

export function updateDebtScheduleItem(
  set: Setter,
  id: string,
  patch: { title?: string; due?: Ymd; amtMinor?: number },
): void {
  set('debts', (prev) =>
    sortDebtsByDue(
      prev.map((d) => {
        if (d.id !== id) return d;
        const nextDue = patch.due ?? d.due;
        const parts = nextDue.split('-');
        const deadlineLabel =
          parts.length === 3 ? `до ${parts[2]}.${parts[1]}.${parts[0]}` : `до ${nextDue}`;
        return {
          ...d,
          title: patch.title !== undefined && patch.title.trim() !== '' ? patch.title.trim() : d.title,
          due: nextDue,
          deadlineLabel,
          amtMinor: patch.amtMinor !== undefined && patch.amtMinor > 0 ? patch.amtMinor : d.amtMinor,
        };
      }),
    ),
  );
}

export function removeDebtScheduleItem(set: Setter, id: string): void {
  set('debts', (prev) => prev.filter((d) => d.id !== id));
}

export function toggleBnplLock(set: Setter, lockId: string): void {
  set('bnplLocks', (prev) =>
    prev.includes(lockId) ? prev.filter((x) => x !== lockId) : [...prev, lockId],
  );
}

export function patchSim(set: Setter, patch: Partial<SimSettings>): void {
  set('sim', (prev) => ({ ...prev, ...patch }));
}

/* ---------- Middle .NET: Code Review, Штаб карьеры, CRM, Техпробелы ---------- */

export function toggleCodeReview(
  set: Setter,
  caseId: string,
  today?: Ymd,
  habitItems?: readonly HabitItem[],
): void {
  let addedNow = false;
  set('codeReviewDone', (prev) => {
    const adding = !prev.includes(caseId);
    addedNow = adding;
    return adding ? [...prev, caseId] : prev.filter((x) => x !== caseId);
  });
  if (addedNow && today !== undefined) {
    recordStudyActivity(set, today, {
      minutes: 15,
      mode: 'net',
      coreHabit: 'code',
      habitItems,
      source: 'code_review',
      label: 'Code Review',
    });
  }
}

export function toggleDotnetLab(
  set: Setter,
  labId: string,
  today?: Ymd,
  habitItems?: readonly HabitItem[],
): boolean {
  let addedNow = false;
  set('dotnetLabsDone', (prev) => {
    const nextDone = !prev[labId];
    addedNow = nextDone;
    return { ...prev, [labId]: nextDone };
  });
  if (addedNow && today !== undefined) {
    recordStudyActivity(set, today, {
      minutes: 10,
      mode: 'net',
      coreHabit: 'code',
      habitItems,
      source: 'lab',
      label: 'Практика / Лаба',
    });
  }
  return addedNow;
}

export function setCodeReviewNote(set: Setter, caseId: string, note: string): void {
  set('codeReviewNotes', (prev) => {
    const next = { ...prev };
    if (note === '') delete next[caseId];
    else next[caseId] = note;
    return next;
  });
}

export function toggleStageOverride(set: Setter, stageKey: string): void {
  set('unlockedStages', (prev) =>
    prev.includes(stageKey) ? prev.filter((x) => x !== stageKey) : [...prev, stageKey],
  );
}

export function toggleCareerId(
  set: Setter,
  field: 'launchDone' | 'trapsDone' | 'whyDone',
  id: string,
): void {
  set('career', (prev) => {
    const list = prev[field];
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    return { ...prev, [field]: next };
  });
}

export function toggleCareerChannelToday(set: Setter, today: Ymd, chId: string): void {
  set('career', (prev) => {
    const baseIds = prev.channelsCheckedDay === today ? prev.channelsCheckedIds : [];
    const next = baseIds.includes(chId)
      ? baseIds.filter((x) => x !== chId)
      : [...baseIds, chId];
    return { ...prev, channelsCheckedDay: today, channelsCheckedIds: next };
  });
}

export function patchCareer(set: Setter, patch: Partial<CareerState>): void {
  set('career', (prev) => ({ ...prev, ...patch }));
}

export function patchLegend(set: Setter, patch: Partial<LegendPassport>): void {
  set('legend', (prev) => ({ ...prev, ...patch }));
}

export function addCrmRow(
  set: Setter,
  row: { company: string; channel: string; salary: string; stage: CrmStage; note: string },
  today: Ymd,
): void {
  const comp = row.company.trim();
  if (comp === '') return;
  const item: CrmRow = {
    id: newId('crm'),
    company: comp,
    channel: row.channel.trim() || 'Telegram',
    salary: row.salary.trim(),
    stage: row.stage,
    note: row.note.trim(),
    updatedDay: today,
  };
  set('crm', (prev) => [item, ...prev]);
}

export function updateCrmRow(
  set: Setter,
  id: string,
  patch: Partial<Omit<CrmRow, 'id'>>,
  today: Ymd,
): void {
  set('crm', (prev) =>
    prev.map((r) => (r.id === id ? { ...r, ...patch, updatedDay: today } : r)),
  );
}

export function removeCrmRow(set: Setter, id: string): void {
  set('crm', (prev) => prev.filter((r) => r.id !== id));
}

export function addTechGap(set: Setter, text: string): void {
  const clean = text.trim();
  if (clean === '') return;
  set('techGaps', (prev) => [...prev, { id: newId('gap'), text: clean, done: false }]);
}

export function addTechGapsBatch(
  set: Setter,
  questions: readonly string[],
  inDeck = true,
): number {
  const cleaned = questions.map((q) => q.trim()).filter((q) => q !== '');
  if (cleaned.length === 0) return 0;
  let added = 0;
  set('techGaps', (prev) => {
    const existing = new Set(prev.map((g) => g.text.trim().toLowerCase()));
    const fresh = cleaned
      .filter((q) => !existing.has(q.toLowerCase()))
      .map((q) => ({ id: newId('gap'), text: q, done: false, inDeck }));
    added = fresh.length;
    return fresh.length === 0 ? prev : [...fresh, ...prev];
  });
  return added;
}

export function toggleTechGap(set: Setter, id: string): void {
  set('techGaps', (prev) => prev.map((g) => (g.id === id ? { ...g, done: !g.done } : g)));
}

export function removeTechGap(set: Setter, id: string): void {
  set('techGaps', (prev) => prev.filter((g) => g.id !== id));
}

export function sendGapToDeck(
  set: Setter,
  gapId: string,
  question: string,
  answer: string,
  block: FlashcardBlockId = 1,
  today?: Ymd,
): void {
  const cardId = addCard(set, 'net', question, answer, block, today ?? toYmd(new Date()));
  set('techGaps', (prev) =>
    prev.map((g) =>
      g.id === gapId
        ? {
            ...g,
            inDeck: true,
            sourceBlock: block,
            ...(cardId ? { linkedCardId: cardId } : {}),
            successReviews: g.successReviews ?? 0,
          }
        : g,
    ),
  );
}

/* ---------- Пакет документов CoE / Виза ---------- */

export function setDocStatus(set: Setter, id: string, status: DocStatus): void {
  set('docChecklist', (prev) => prev.map((d) => (d.id === id ? { ...d, status } : d)));
}

export function updateDocNote(set: Setter, id: string, note: string): void {
  set('docChecklist', (prev) => prev.map((d) => (d.id === id ? { ...d, note } : d)));
}

export function addDocItem(
  set: Setter,
  item: {
    group: DocGroupId;
    title: string;
    windowHint?: string;
    validityHint?: string;
    worldRule?: 'both' | 'world_b';
    note?: string;
  },
): void {
  const clean = item.title.trim();
  if (clean === '') return;
  set('docChecklist', (prev) => [
    ...prev,
    {
      id: newId('doc'),
      group: item.group,
      title: clean,
      status: 'todo',
      windowHint: item.windowHint?.trim() || 'До вылета JP28',
      validityHint: item.validityHint?.trim() || 'Проверить срок действия',
      worldRule: item.worldRule ?? 'both',
      note: item.note?.trim() || '',
    },
  ]);
}

export function removeDocItem(set: Setter, id: string): void {
  set('docChecklist', (prev) => prev.filter((d) => d.id !== id));
}

/* ---------- Единый прогресс офлайн-академии (Японский / .NET / ITPEC / Карьера) ---------- */

export function markLessonDone(
  set: Setter,
  lessonId: string,
  today: Ymd,
  quizScore?: number,
): void {
  if (!lessonId.trim()) return;
  set('lessonProgress', (prev) => {
    const existing = prev[lessonId];
    const bestScore =
      quizScore !== undefined
        ? Math.max(existing?.quizScore ?? 0, Math.min(100, Math.max(0, Math.round(quizScore))))
        : existing?.quizScore;
    return {
      ...prev,
      [lessonId]: {
        doneAt: today,
        ...(bestScore !== undefined ? { quizScore: bestScore } : {}),
      },
    };
  });
}

export function toggleLessonDone(set: Setter, lessonId: string, today: Ymd): void {
  set('lessonProgress', (prev) => {
    if (prev[lessonId]) {
      const next = { ...prev };
      delete next[lessonId];
      return next;
    }
    return { ...prev, [lessonId]: { doneAt: today } };
  });
}

export function recordExamAttempt(
  set: Setter,
  attempt: {
    readonly track: ExamTrackId;
    readonly day: Ymd;
    readonly score: number;
    readonly total: number;
    readonly passed: boolean;
  },
): void {
  if (attempt.total <= 0) return;
  set('examHistory', (prev) => [
    {
      id: newId('exam'),
      track: attempt.track,
      day: attempt.day,
      score: Math.max(0, Math.min(attempt.total, Math.round(attempt.score))),
      total: Math.round(attempt.total),
      passed: attempt.passed,
    },
    ...prev.slice(0, 49),
  ]);
}

export function toggleCareerCheck(set: Setter, id: string): void {
  set('careerChecklist', (prev) => ({ ...prev, [id]: !prev[id] }));
}

/* ---------- Проекты, этапы, шаги и вехи ---------- */

export function addProject(set: Setter, title: string, withStages = false): string {
  const clean = title.trim();
  if (clean === '') return '';
  const id = newId('proj');
  const project: Project = {
    id,
    title: clean,
    steps: [],
    archived: false,
    ...(withStages
      ? {
          stages: [
            {
              id: newId('pst'),
              code: '01',
              date: 'Этап 1',
              title: 'Стартовый этап',
              summary: '',
              steps: [],
            },
          ],
        }
      : {}),
  };
  set('projects', (prev) => [...prev, project]);
  return id;
}

export function toggleArchiveProject(set: Setter, id: string): void {
  set('projects', (prev) =>
    prev.map((p) => (p.id === id ? { ...p, archived: !p.archived } : p)),
  );
}

export function removeProject(set: Setter, id: string): void {
  set('projects', (prev) => prev.filter((p) => p.id !== id));
}

export function addProjectStage(
  set: Setter,
  projectId: string,
  title: string,
  date: string,
  summary: string,
): void {
  const clean = title.trim();
  if (clean === '') return;
  set('projects', (prev) =>
    prev.map((p) => {
      if (p.id !== projectId) return p;
      const stages = p.stages ?? [];
      const code = String(stages.length + 1).padStart(2, '0');
      return {
        ...p,
        stages: [
          ...stages,
          {
            id: newId('pst'),
            code,
            date: date.trim() || `Этап ${code}`,
            title: clean,
            summary: summary.trim(),
            steps: [],
          },
        ],
      };
    }),
  );
}

export function addStep(
  set: Setter,
  projectId: string,
  text: string,
  opts?: { stageId?: string; tag?: string; guide?: string },
): void {
  const clean = text.trim();
  if (clean === '') return;
  const step = {
    id: newId('step'),
    text: clean,
    done: false,
    ...(opts?.tag ? { tag: opts.tag.trim() } : {}),
    ...(opts?.guide ? { guide: opts.guide.trim() } : {}),
  };
  set('projects', (prev) =>
    prev.map((p) => {
      if (p.id !== projectId) return p;
      if (opts?.stageId && p.stages) {
        return {
          ...p,
          stages: p.stages.map((st) =>
            st.id === opts.stageId ? { ...st, steps: [...st.steps, step] } : st,
          ),
        };
      }
      return { ...p, steps: [...p.steps, step] };
    }),
  );
}

export function toggleStep(
  set: Setter,
  projectId: string,
  stepId: string,
  stageId?: string,
  today?: Ymd,
): void {
  let nextDone: boolean | null = null;
  set('projects', (prev) =>
    prev.map((p) => {
      if (p.id !== projectId) return p;
      if (stageId && p.stages) {
        return {
          ...p,
          stages: p.stages.map((st) =>
            st.id === stageId
              ? {
                  ...st,
                  steps: st.steps.map((s) => {
                    if (s.id !== stepId) return s;
                    nextDone = !s.done;
                    return { ...s, done: nextDone };
                  }),
                }
              : st,
          ),
        };
      }
      return {
        ...p,
        steps: p.steps.map((s) => {
          if (s.id !== stepId) return s;
          nextDone = !s.done;
          return { ...s, done: nextDone };
        }),
      };
    }),
  );
  if (projectId === 'proj_jp28_master' && nextDone !== null) {
    const syncDate = today ?? toYmd(new Date());
    if (stepId === 's3_5') {
      setJpStepDone(set, 'jp2_8', nextDone);
      setMilestoneDone(set, 'm5', nextDone, syncDate);
    } else if (stepId === 's4_1') {
      setJpStepDone(set, 'jp3_8', nextDone);
      setMilestoneDone(set, 'm6', nextDone, syncDate);
    } else if (stepId === 's7_1') {
      setJpStepDone(set, 'jp4_7', nextDone);
    } else if (stepId === 's7_5') {
      setMilestoneDone(set, 'm8', nextDone, syncDate);
    }
  }
}

export function updateStepGuide(
  set: Setter,
  projectId: string,
  stepId: string,
  guide: string,
  stageId?: string,
): void {
  set('projects', (prev) =>
    prev.map((p) => {
      if (p.id !== projectId) return p;
      if (stageId && p.stages) {
        return {
          ...p,
          stages: p.stages.map((st) =>
            st.id === stageId
              ? {
                  ...st,
                  steps: st.steps.map((s) => (s.id === stepId ? { ...s, guide } : s)),
                }
              : st,
          ),
        };
      }
      return {
        ...p,
        steps: p.steps.map((s) => (s.id === stepId ? { ...s, guide } : s)),
      };
    }),
  );
}

export function removeStep(
  set: Setter,
  projectId: string,
  stepId: string,
  stageId?: string,
): void {
  set('projects', (prev) =>
    prev.map((p) => {
      if (p.id !== projectId) return p;
      if (stageId && p.stages) {
        return {
          ...p,
          stages: p.stages.map((st) =>
            st.id === stageId
              ? { ...st, steps: st.steps.filter((s) => s.id !== stepId) }
              : st,
          ),
        };
      }
      return { ...p, steps: p.steps.filter((s) => s.id !== stepId) };
    }),
  );
}

export function toggleMilestone(set: Setter, id: string, today: Ymd): void {
  let nextDone: boolean | null = null;
  set('milestones', (prev) =>
    prev.map((m) => {
      if (m.id !== id) return m;
      nextDone = !m.done;
      return { ...m, done: nextDone, date: nextDone ? today : '' };
    }),
  );
  if (nextDone !== null) {
    if (id === 'm5') {
      setJpStepDone(set, 'jp2_8', nextDone);
      setMasterStepDone(set, 's3_5', nextDone);
    } else if (id === 'm6') {
      setJpStepDone(set, 'jp3_8', nextDone);
      setMasterStepDone(set, 's4_1', nextDone);
    } else if (id === 'm8') {
      setMasterStepDone(set, 's7_5', nextDone);
    }
  }
}

/* ---------- Заметки и произвольные Списки / Коллекции ---------- */

export function addNote(set: Setter, initial?: { title?: string; body?: string; collection?: string }): string {
  const id = newId('note');
  const note: Note = {
    id,
    title: initial?.title?.trim() ?? '',
    collection: initial?.collection?.trim() ?? '',
    body: initial?.body ?? '',
    updatedAt: Date.now(),
    archived: false,
  };
  set('notes', (prev) => [note, ...prev]);
  return id;
}

export type NotePatch = Partial<Pick<Note, 'title' | 'collection' | 'body' | 'archived'>>;

export function updateNote(set: Setter, id: string, patch: NotePatch): void {
  set('notes', (prev) =>
    prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)),
  );
}

export function removeNote(set: Setter, id: string): void {
  set('notes', (prev) => prev.filter((n) => n.id !== id));
}

export function addCustomList(set: Setter, title: string, icon = '冊'): string {
  const clean = title.trim();
  if (clean === '') return '';
  const id = newId('list');
  set('lists', (prev) => [
    ...prev,
    { id, title: clean, icon: icon.trim() || '冊', items: [], archived: false },
  ]);
  return id;
}

export function toggleArchiveList(set: Setter, listId: string): void {
  set('lists', (prev) =>
    prev.map((l) => (l.id === listId ? { ...l, archived: !l.archived } : l)),
  );
}

export function removeCustomList(set: Setter, listId: string): void {
  set('lists', (prev) => prev.filter((l) => l.id !== listId));
}

export function addListEntry(
  set: Setter,
  listId: string,
  text: string,
  meta = '',
): void {
  const clean = text.trim();
  if (clean === '') return;
  set('lists', (prev) =>
    prev.map((l) =>
      l.id === listId
        ? {
            ...l,
            items: [
              ...l.items,
              { id: newId('li'), text: clean, meta: meta.trim(), done: false },
            ],
          }
        : l,
    ),
  );
}

export function toggleListEntry(set: Setter, listId: string, entryId: string): void {
  set('lists', (prev) =>
    prev.map((l) =>
      l.id === listId
        ? {
            ...l,
            items: l.items.map((it) =>
              it.id === entryId ? { ...it, done: !it.done } : it,
            ),
          }
        : l,
    ),
  );
}

export function removeListEntry(set: Setter, listId: string, entryId: string): void {
  set('lists', (prev) =>
    prev.map((l) =>
      l.id === listId
        ? { ...l, items: l.items.filter((it) => it.id !== entryId) }
        : l,
    ),
  );
}
