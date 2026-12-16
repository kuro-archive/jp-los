import { describe, expect, it } from 'vitest';
import { DOTNET_BLOCK_MODULES } from '../../src/data/dotnet-academy';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import { JP_LESSONS } from '../../src/data/jp-curriculum';
import { isValidKnownDocData } from '../../src/store/docValidators';
import { EMPTY_DATA, type Setter, type UiData } from '../../src/ui/dash/data';
import {
  buildDotnetLearningPlan,
  buildJapaneseLearningPlan,
  summarizeTodayLedger,
} from '../../src/ui/dash/LearningTrackHeader';
import type { MoneyPort } from '../../src/ui/dash/model';
import {
  addJpMinutes,
  gradeCardSrs,
  recordStudyActivity,
  toggleCodeReview,
  toggleDotnetLab,
} from '../../src/ui/dash/ops';
import { computeJapanReadiness } from '../../src/ui/dash/Pulse';

const TODAY = '2026-12-13';

function createStore(initial: UiData = EMPTY_DATA): {
  readonly get: () => UiData;
  readonly set: Setter;
} {
  let state: UiData = { ...initial };
  const set: Setter = (key, next) => {
    const prev = state[key];
    const resolved =
      typeof next === 'function' ? (next as (p: typeof prev) => typeof prev)(prev) : next;
    state = { ...state, [key]: resolved };
  };
  return { get: () => state, set };
}

const CONNECTED_MONEY: Pick<MoneyPort, 'connected' | 'view'> = {
  connected: true,
  view: {
    balance: {
      cardLabel: '0 ₽',
      cardMinor: 0,
      savingsLabel: '¥0',
      savingsRubLabel: '0 ₽',
      savingsJpy: 0,
      savingsRubMinor: 0,
      jpyRateMicro: 750_000,
      debtLabel: '74 564 ₽',
      debtMinor: 7_456_400,
      debtHint: '',
      netLabel: '0 ₽',
      netMinor: 0,
      limitSpentLabel: '0 ₽',
      limitTotalLabel: '30 000 ₽',
      limitMinor: 3_000_000,
      spentMinor: 0,
      limitRatio: 0,
    },
    lastShift: { amountText: '5000', hoursText: '12', avgShiftMinor: 500_000 },
    events: [],
    recent: [],
    deadlines: [],
  },
};

describe('Единый авто-учёт времени и прогресса занятий', () => {
  it('recordStudyActivity синхронно начисляет фокус, часы JP, тип сессии и привычки ритма', () => {
    const store = createStore();
    const credited = recordStudyActivity(store.set, TODAY, {
      minutes: 15,
      mode: 'jp',
      jpSessionType: 'grammar',
      coreHabit: 'jp',
      habitItems: store.get().habitItems,
    });
    expect(credited).toBe(15);
    expect(store.get().focus[TODAY]).toBe(15);
    expect(store.get().jpLog[TODAY]).toBe(15);
    expect(store.get().jpTypeLog[TODAY]).toBe('grammar');
    expect((store.get().habits[TODAY] ?? []).length).toBeGreaterThanOrEqual(1);

    // .NET активность начисляет в focus, но не в jpLog
    recordStudyActivity(store.set, TODAY, {
      minutes: 20,
      mode: 'net',
      coreHabit: 'net',
      habitItems: store.get().habitItems,
    });
    expect(store.get().focus[TODAY]).toBe(35);
    expect(store.get().jpLog[TODAY]).toBe(15);
  });

  it('gradeCardSrs засчитывает время FSRS (~30 сек/карта: +1 мин с 1-й карты, 10 карт = +5 мин)', () => {
    const jpCard = EMPTY_DATA.cards.find((c) => c.deck === 'jp')!;
    const netCard = EMPTY_DATA.cards.find((c) => c.deck === 'net')!;
    expect(jpCard).toBeDefined();
    expect(netCard).toBeDefined();

    const jpStore = createStore();
    gradeCardSrs(jpStore.set, jpCard.id, 'good', TODAY, jpStore.get().habitItems);
    expect(jpStore.get().focus[TODAY]).toBe(1);
    expect(jpStore.get().jpLog[TODAY]).toBe(1);
    expect(jpStore.get().jpTypeLog[TODAY]).toBe('anki');

    // 2-я карта не добавляет лишнюю минуту, 3-я добавляет ещё +1
    gradeCardSrs(jpStore.set, jpCard.id, 'good', TODAY, jpStore.get().habitItems);
    expect(jpStore.get().focus[TODAY]).toBe(1);
    gradeCardSrs(jpStore.set, jpCard.id, 'easy', TODAY, jpStore.get().habitItems);
    expect(jpStore.get().focus[TODAY]).toBe(2);
    expect(jpStore.get().jpLog[TODAY]).toBe(2);

    // Доводим до 10 карточек -> ровно +5 минут
    for (let i = 0; i < 7; i += 1) {
      gradeCardSrs(jpStore.set, jpCard.id, 'good', TODAY, jpStore.get().habitItems);
    }
    expect(jpStore.get().flashLog[TODAY]).toBe(10);
    expect(jpStore.get().focus[TODAY]).toBe(5);
    expect(jpStore.get().jpLog[TODAY]).toBe(5);

    // Колода .NET начисляет в focus, но не трогает jpLog
    const netStore = createStore();
    gradeCardSrs(netStore.set, netCard.id, 'good', TODAY, netStore.get().habitItems);
    expect(netStore.get().focus[TODAY]).toBe(1);
    expect(netStore.get().jpLog[TODAY]).toBeUndefined();
  });

  it('toggleCodeReview засчитывает +15 мин при отметке кейса и не дублирует при снятии', () => {
    const store = createStore();
    toggleCodeReview(store.set, 'cr_async_void', TODAY, store.get().habitItems);
    expect(store.get().codeReviewDone).toContain('cr_async_void');
    expect(store.get().focus[TODAY]).toBe(15);

    // Снятие галочки не добавляет и не ломает фокус
    toggleCodeReview(store.set, 'cr_async_void', TODAY, store.get().habitItems);
    expect(store.get().codeReviewDone).not.toContain('cr_async_void');
    expect(store.get().focus[TODAY]).toBe(15);
  });

  it('computeJapanReadiness сразу отражает пройденные уроки Академий JP и .NET', () => {
    const firstJpLesson = JP_LESSONS[0]!;
    const firstNetBlock = DOTNET_BLOCK_MODULES[0]!;
    const progressed: UiData = {
      ...EMPTY_DATA,
      lessonProgress: {
        [firstJpLesson.id]: { doneAt: TODAY, quizScore: 100 },
        [firstNetBlock.lessonId]: { doneAt: TODAY, quizScore: 80 },
      },
      jpLog: { [TODAY]: firstJpLesson.estMinutes },
    };
    const res = computeJapanReadiness(progressed, CONNECTED_MONEY);
    const jpRow = res.rows.find((r) => r.key === 'japanese');
    const netRow = res.rows.find((r) => r.key === 'dotnet');

    expect(jpRow?.progress).toBeGreaterThan(0);
    expect(jpRow?.detail).toContain(`ур. 1/${JP_LESSONS.length}`);
    expect(netRow?.progress).toBeGreaterThan(0);
    expect(netRow?.detail).toContain(`блоки 1/${DOTNET_BLOCK_MODULES.length}`);
  });

  it('studyLedger прозрачно накапливает и группирует активности дня, включая прописи и лабы .NET', () => {
    const store = createStore();

    // Прописи: дважды по +2 мин агрегируются в одну запись «Прописи» (+4м, count=2)
    recordStudyActivity(store.set, TODAY, {
      minutes: 2,
      mode: 'jp',
      jpSessionType: 'reading',
      coreHabit: 'jp',
      habitItems: store.get().habitItems,
      source: 'writing',
      label: 'Прописи',
    });
    recordStudyActivity(store.set, TODAY, {
      minutes: 2,
      mode: 'jp',
      jpSessionType: 'reading',
      coreHabit: 'jp',
      habitItems: store.get().habitItems,
      source: 'writing',
      label: 'Прописи',
    });
    addJpMinutes(store.set, TODAY, 30, 'grammar', store.get().habitItems);
    addJpMinutes(store.set, TODAY, -15, undefined, store.get().habitItems);

    const jpSummary = summarizeTodayLedger(store.get(), TODAY, 'jp');
    expect(jpSummary.totalMinutes).toBe(19);
    expect(jpSummary.habitDone).toBe(true);
    expect(jpSummary.entries).toEqual([
      { mode: 'jp', source: 'manual', label: 'Ручной лог', minutes: 15, count: 1 },
      { mode: 'jp', source: 'writing', label: 'Прописи', minutes: 4, count: 2 },
    ]);

    // Практическая лаба .NET начисляет +10 мин при отметке и не дублирует при снятии
    const added = toggleDotnetLab(store.set, 'acad_1_0', TODAY, store.get().habitItems);
    expect(added).toBe(true);
    expect(store.get().dotnetLabsDone['acad_1_0']).toBe(true);
    const removed = toggleDotnetLab(store.set, 'acad_1_0', TODAY, store.get().habitItems);
    expect(removed).toBe(false);
    expect(store.get().dotnetLabsDone['acad_1_0']).toBe(false);

    const netSummary = summarizeTodayLedger(store.get(), TODAY, 'net');
    expect(netSummary.totalMinutes).toBe(10);
    expect(netSummary.habitDone).toBe(true);
    expect(netSummary.entries).toEqual([
      { mode: 'net', source: 'lab', label: 'Практика / Лаба', minutes: 10, count: 1 },
    ]);

    // Валидатор коллекции studyLedger пропускает корректный день и отклоняет битые записи
    expect(isValidKnownDocData('studyLedger', store.get().studyLedger[TODAY])).toBe(true);
    expect(
      isValidKnownDocData('studyLedger', [
        { mode: 'jp', source: 'writing', label: 'Прописи', minutes: -5, count: 1 },
      ]),
    ).toBe(false);
  });

  it('пошаговый маршрут Японского и .NET ведёт с базы (Азбука / Академия) и двигает к следующему шагу', () => {
    const jpStart = buildJapaneseLearningPlan(EMPTY_DATA, TODAY);
    expect(jpStart.currentStepNumber).toBe(1);
    expect(jpStart.nextAction.targetTab).toBe('kana');

    // Когда вся базовая хирагана и катакана освоены -> ведёт в Курс N5–N3 (шаг 2)
    const masteredKana = Object.fromEntries(
      [...HIRAGANA_SEED, ...KATAKANA_SEED]
        .filter((k) => k.variant !== 'dakuten')
        .map((k) => [
          k.char,
          { attempts: 1, errors: 0, lastScore: 95, hard: false, updatedAt: 1 },
        ]),
    );
    const jpAfterKana = buildJapaneseLearningPlan(
      { ...EMPTY_DATA, practiceStats: masteredKana },
      TODAY,
    );
    expect(jpAfterKana.currentStepNumber).toBe(2);
    expect(jpAfterKana.nextAction.targetTab).toBe('course');

    // В .NET новичок стартует с Академии (шаг 1), а после закрытия 3 блоков переходит к закреплению колоды
    const netStart = buildDotnetLearningPlan(EMPTY_DATA, TODAY);
    expect(netStart.currentStepNumber).toBe(1);
    expect(netStart.nextAction.targetTab).toBe('academy');

    const threeBlocks = Object.fromEntries(
      DOTNET_BLOCK_MODULES.slice(0, 3).map((m) => [m.lessonId, { doneAt: TODAY, quizScore: 90 }]),
    );
    const netAfter3Blocks = buildDotnetLearningPlan(
      { ...EMPTY_DATA, lessonProgress: threeBlocks },
      TODAY,
    );
    expect(netAfter3Blocks.currentStepNumber).toBe(2);
    expect(netAfter3Blocks.nextAction.targetTab).toBe('deck');
  });
});
