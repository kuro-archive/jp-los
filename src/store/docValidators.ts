/* Валидаторы известных коллекций DocRecord для normalizeState().
 * Неизвестные (более новые) коллекции пропускаются без потерь,
 * а известные проходят проверку структуры данных до применения. */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every(isStr);

const isTask = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['text']) &&
  isBool(v['done']) &&
  (v['due'] === null || isStr(v['due'])) &&
  (v['subjectId'] === undefined || isStr(v['subjectId']));

const isStudySubject = (v: unknown): boolean =>
  isObj(v) && isStr(v['id']) && isStr(v['title']) && isStr(v['tag']) && isStr(v['note']);

const isStep = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['text']) &&
  isBool(v['done']) &&
  (v['tag'] === undefined || isStr(v['tag'])) &&
  (v['guide'] === undefined || isStr(v['guide']));

const isProjectStage = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['code']) &&
  isStr(v['title']) &&
  Array.isArray(v['steps']) &&
  v['steps'].every(isStep);

const isProject = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  Array.isArray(v['steps']) &&
  v['steps'].every(isStep) &&
  (v['stages'] === undefined || (Array.isArray(v['stages']) && v['stages'].every(isProjectStage)));

const isMilestone = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['code']) &&
  isStr(v['title']) &&
  isBool(v['done']) &&
  isStr(v['date']);

const isNote = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['collection']) &&
  isStr(v['body']) &&
  isNum(v['updatedAt']);

const isListEntry = (v: unknown): boolean =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isStr(v['meta']) && isBool(v['done']);

const isCustomList = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['icon']) &&
  Array.isArray(v['items']) &&
  v['items'].every(isListEntry);

const isCard = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  (v['deck'] === 'jp' || v['deck'] === 'net') &&
  isStr(v['front']) &&
  isStr(v['back']) &&
  isBool(v['known']) &&
  isNum(v['seen']);

const isWish = (v: unknown): boolean =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isStr(v['priceText']) && isNum(v['startedAt']);

const isTimer = (v: unknown): boolean =>
  isObj(v) && isNum(v['endsAt']) && isNum(v['totalMs']);

const isNow = (v: unknown): boolean =>
  isObj(v) &&
  (v['pinned'] === null || isStr(v['pinned'])) &&
  (v['budget'] === 'm30' || v['budget'] === 'h12' || v['budget'] === 'h3') &&
  (v['timer'] === null || isTimer(v['timer']));

const isDebtItem = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['title']) &&
  isStr(v['deadlineLabel']) &&
  isStr(v['due']) &&
  typeof v['amtMinor'] === 'number' &&
  Number.isSafeInteger(v['amtMinor']) &&
  v['amtMinor'] >= 0 &&
  isBool(v['paid']);

const isSimSettings = (v: unknown): boolean =>
  isObj(v) &&
  (v['scenario'] === 'A' || v['scenario'] === 'B') &&
  isNum(v['monthlySaveRub']) &&
  isNum(v['startMonths']) &&
  isNum(v['fxRate']) &&
  (v['housing'] === '1k' || v['housing'] === 'share');

const isCrmRow = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['company']) &&
  isStr(v['channel']) &&
  isStr(v['salary']) &&
  isStr(v['stage']) &&
  isStr(v['note']) &&
  isStr(v['updatedDay']);

const isTechGap = (v: unknown): boolean =>
  isObj(v) && isStr(v['id']) && isStr(v['text']) && isBool(v['done']);

const isLegend = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['arch']) &&
  isStr(v['inc']) &&
  isStr(v['cicd']) &&
  isStr(v['load']) &&
  isStr(v['trick']);

const isCareer = (v: unknown): boolean =>
  isObj(v) &&
  isStrArr(v['launchDone']) &&
  isStrArr(v['trapsDone']) &&
  isStrArr(v['whyDone']) &&
  isStr(v['channelsCheckedDay']) &&
  isStrArr(v['channelsCheckedIds']) &&
  isNum(v['ndflNetMonthly']);

const isJpStep = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  isStr(v['tag']) &&
  isNum(v['mins']) &&
  isBool(v['mobile']) &&
  isBool(v['done']) &&
  isStr(v['title']) &&
  isStr(v['guide']);

const isJpStage = (v: unknown): boolean =>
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

const isJpVocab = (v: unknown): boolean =>
  isObj(v) && isNum(v['words']) && isNum(v['kanji']) && isNum(v['baseMinutes']);

const isHabitItem = (v: unknown): boolean =>
  isObj(v) && isStr(v['id']) && isStr(v['label']);

const isHabitItemList = (v: unknown): boolean =>
  Array.isArray(v) && v.every(isHabitItem);

const isJpSessionType = (v: unknown): boolean =>
  v === 'anki' || v === 'grammar' || v === 'reading' || v === 'listening';

const isDayMode = (v: unknown): boolean =>
  v === 'normal' || v === 'shift' || v === 'low';

const isKanjiMark = (v: unknown): boolean =>
  v === 'learning' || v === 'known';

const isPracticeCharStat = (v: unknown): boolean =>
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

const isDocCheckItem = (v: unknown): boolean =>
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

const isLessonProgressEntry = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['doneAt']) &&
  (v['quizScore'] === undefined || (isNum(v['quizScore']) && v['quizScore'] >= 0 && v['quizScore'] <= 100));

const isExamAttempt = (v: unknown): boolean =>
  isObj(v) &&
  isStr(v['id']) &&
  (v['track'] === 'jlpt_n5' ||
    v['track'] === 'jlpt_n4' ||
    v['track'] === 'jlpt_n3' ||
    v['track'] === 'itpec_fe' ||
    v['track'] === 'dotnet_check') &&
  isStr(v['day']) &&
  isNum(v['score']) &&
  isNum(v['total']) &&
  v['total'] > 0 &&
  isBool(v['passed']);

const isStudyLedgerEntry = (v: unknown): boolean =>
  isObj(v) &&
  (v['mode'] === 'jp' || v['mode'] === 'net' || v['mode'] === 'focus') &&
  (v['source'] === 'kana' ||
    v['source'] === 'writing' ||
    v['source'] === 'lesson' ||
    v['source'] === 'fsrs' ||
    v['source'] === 'code_review' ||
    v['source'] === 'lab' ||
    v['source'] === 'exam' ||
    v['source'] === 'sim' ||
    v['source'] === 'ai' ||
    v['source'] === 'timer' ||
    v['source'] === 'manual' ||
    v['source'] === 'other') &&
  isStr(v['label']) &&
  isNum(v['minutes']) &&
  v['minutes'] > 0 &&
  isNum(v['count']) &&
  v['count'] >= 1;

const isStudyLedgerDay = (v: unknown): boolean =>
  Array.isArray(v) && v.every(isStudyLedgerEntry);

export const KNOWN_DOC_VALIDATORS: Readonly<Record<string, (v: unknown) => boolean>> = {
  tasks: isTask,
  study: isTask,
  studySubjects: isStudySubject,
  projects: isProject,
  milestones: isMilestone,
  notes: isNote,
  lists: isCustomList,
  cards: isCard,
  wishes: isWish,
  inbox: isStr,
  habitItems: isHabitItemList,
  habits: isStrArr,
  rhythmShiftDays: isBool,
  dayModes: isDayMode,
  dotnetLabsDone: isBool,
  focus: isNum,
  now: isNow,
  debts: isDebtItem,
  bnplLocks: isStrArr,
  sim: isSimSettings,
  codeReviewDone: isStrArr,
  codeReviewNotes: isStr,
  unlockedStages: isStrArr,
  crm: isCrmRow,
  techGaps: isTechGap,
  legend: isLegend,
  career: isCareer,
  jpLog: isNum,
  jpTypeLog: isJpSessionType,
  jpVocab: isJpVocab,
  jpStages: isJpStage,
  kanjiStatus: isKanjiMark,
  practiceStats: isPracticeCharStat,
  flashLog: isNum,
  docChecklist: isDocCheckItem,
  lessonProgress: isLessonProgressEntry,
  examHistory: isExamAttempt,
  careerChecklist: isBool,
  studyLedger: isStudyLedgerDay,
};

/** Проверяет payload документа. Для неизвестных коллекций всегда возвращает true (lossless forward-compat). */
export function isValidKnownDocData(col: string, data: unknown): boolean {
  const validator = Object.hasOwn(KNOWN_DOC_VALIDATORS, col)
    ? KNOWN_DOC_VALIDATORS[col]
    : undefined;
  return validator === undefined ? true : validator(data);
}
