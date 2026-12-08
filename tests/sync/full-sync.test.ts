import { describe, expect, it } from 'vitest';
import {
  CAREER_CHANNELS,
  CAREER_LAUNCH_STEPS,
  CAREER_TRAPS_20,
  CAREER_WHY_10,
  defaultLegendPassport,
} from '../../src/data/career';
import { codeReviewCases, defaultFlashcards } from '../../src/data/dotnet';
import { bnplItems, defaultDebts } from '../../src/data/finance';
import { defaultJpStages } from '../../src/data/japanese';
import {
  defaultMilestones,
  defaultPlanStages,
  emergencyProtocols,
  shortWindows,
} from '../../src/data/plan';
import { defaultTasks } from '../../src/data/study';
import { parseBackup } from '../../src/store/actions';
import { seedState } from '../../src/store/seed';
import { mergeStates } from '../../src/sync/merge';
import { fingerprint } from '../../src/sync/sync';
import {
  buildCounters,
  computeUiDiff,
  DEFAULT_CARDS,
  DEFAULT_JP28_PROJECT,
  DEFAULT_JP_STAGES,
  DEFAULT_LISTS,
  DEFAULT_STUDY_SUBJECTS,
  DEFAULT_STUDY_TASKS,
  readUiData,
} from '../../src/ui/dash/data';
import type { AppState, DocRecord } from '../../src/domain/types';
import { seedList, seedOne } from '../../src/store/docs';

function seededFullState(): AppState {
  const s = seedState();
  const docs: Record<string, DocRecord> = {};
  const records = [
    ...seedList(s, 'cards', DEFAULT_CARDS, 'seed'),
    ...seedList(s, 'debts', defaultDebts, 'seed'),
    ...seedList(s, 'studySubjects', DEFAULT_STUDY_SUBJECTS, 'seed'),
    ...seedList(s, 'study', DEFAULT_STUDY_TASKS, 'seed'),
    ...seedList(s, 'projects', [DEFAULT_JP28_PROJECT], 'seed'),
    ...seedList(s, 'milestones', defaultMilestones, 'seed'),
    ...seedList(s, 'lists', DEFAULT_LISTS, 'seed'),
    ...seedList(s, 'jpStages', DEFAULT_JP_STAGES, 'seed'),
    ...seedOne(s, 'legend', defaultLegendPassport, 'seed'),
  ];
  for (const r of records) docs[r.id] = r;
  return { ...s, docs };
}

describe('Извлечённые реальные данные JP28', () => {
  it('содержат полный объём колод, этапов, каналов и платежей без заглушек', () => {
    expect(defaultDebts.length).toBe(10);
    expect(bnplItems.length).toBe(5);
    expect(defaultPlanStages.length).toBeGreaterThanOrEqual(8);
    expect(defaultPlanStages.reduce((n, st) => n + st.steps.length, 0)).toBeGreaterThanOrEqual(43);
    expect(emergencyProtocols.length).toBe(6);
    expect(defaultMilestones.length).toBeGreaterThanOrEqual(8);
    expect(shortWindows.length).toBe(7);
    expect(defaultJpStages.length).toBeGreaterThanOrEqual(4);
    expect(defaultJpStages.reduce((n, st) => n + st.steps.length, 0)).toBeGreaterThanOrEqual(28);
    expect(defaultFlashcards.length).toBeGreaterThanOrEqual(186);
    expect(codeReviewCases.length).toBe(16);
    expect(CAREER_LAUNCH_STEPS.length).toBe(12);
    expect(CAREER_CHANNELS.reduce((n, g) => n + g.items.length, 0)).toBe(23);
    expect(CAREER_TRAPS_20.length).toBe(20);
    expect(CAREER_WHY_10.length).toBe(10);
    expect(defaultTasks.length).toBe(6);
  });
});

describe('Полный Gist-синк и JSON-бэкап всех разделов', () => {
  it('сохраняет и сливает задачи, японский, карточки, CRM, паспорт легенды и заметки', () => {
    const devA = seededFullState();
    const devB = seededFullState();

    // На устройстве A добавили задачу и часы японского
    const uiA = readUiData(devA);
    const diffTasks = computeUiDiff(
      devA,
      'tasks',
      [{ id: 't_sync_1', text: 'Оплатить консульский сбор', done: false, due: '2027-03-25' }],
      'dev_a',
    );
    const diffJp = computeUiDiff(devA, 'jpLog', { '2026-12-01': 45 }, 'dev_a');
    for (const d of [...diffTasks, ...diffJp]) devA.docs[d.id] = d;

    // На устройстве B добавили компанию в CRM и обновили паспорт легенды
    const uiB = readUiData(devB);
    const diffCrm = computeUiDiff(
      devB,
      'crm',
      [
        {
          id: 'crm_1',
          company: 'Nord Clan',
          channel: '@rabotacschap',
          salary: '220к net',
          stage: 'tech',
          note: 'Live Code Review',
          updatedDay: '2026-12-01',
        },
      ],
      'dev_b',
    );
    const diffLegend = computeUiDiff(
      devB,
      'legend',
      { ...uiB.legend, trick: 'Обновлённый блок легенды' },
      'dev_b',
    );
    for (const d of [...diffCrm, ...diffLegend]) devB.docs[d.id] = d;

    const merged = mergeStates(devA, devB);
    const jsonRoundtrip = parseBackup(JSON.stringify(merged));
    expect(fingerprint(jsonRoundtrip)).toBe(fingerprint(merged));

    const finalUi = readUiData(jsonRoundtrip);
    expect(finalUi.tasks).toHaveLength(1);
    expect(finalUi.tasks[0]?.text).toBe('Оплатить консульский сбор');
    expect(finalUi.jpLog['2026-12-01']).toBe(45);
    expect(finalUi.crm).toHaveLength(1);
    expect(finalUi.crm[0]?.company).toBe('Nord Clan');
    expect(finalUi.legend.trick).toBe('Обновлённый блок легенды');
    const netSeed = finalUi.cards.filter((c) => c.deck === 'net').length;
    expect(netSeed).toBeGreaterThanOrEqual(186);

    const counters = buildCounters(finalUi, '0 ₽');
    expect(counters.dotnet).toContain(`/${netSeed} карт`);
    expect(counters.japanese).toContain('0.8 ч / 950 ч');
    expect(counters.projects).toContain(`вехи 0/${finalUi.milestones.length}`);
    expect(uiA.debts.length).toBe(10);
  });

  it('синхронизирует редактируемые привычки, тип сессий JP, расписание SRS и счётчик карточек за день', () => {
    const devA = seededFullState();
    const devB = seededFullState();

    const diffHabits = computeUiDiff(
      devA,
      'habitItems',
      [
        { id: 'jp', label: 'Японский · 45м' },
        { id: 'net', label: 'Карточки .NET' },
        { id: 'sleep', label: 'Сон до 00:30' },
      ],
      'dev_a',
    );
    const diffJpType = computeUiDiff(devA, 'jpTypeLog', { '2026-12-01': 'reading' }, 'dev_a');
    for (const d of [...diffHabits, ...diffJpType]) devA.docs[d.id] = d;

    const uiB = readUiData(devB);
    const updatedCards = uiB.cards.map((c, idx) =>
      idx === 0 ? { ...c, known: true, nextReviewAt: '2026-12-08', due: '2026-12-08' } : c,
    );
    const diffCards = computeUiDiff(devB, 'cards', updatedCards, 'dev_b');
    const diffFlash = computeUiDiff(devB, 'flashLog', { '2026-12-01': 7 }, 'dev_b');
    for (const d of [...diffCards, ...diffFlash]) devB.docs[d.id] = d;

    const merged = mergeStates(devA, devB);
    const restored = parseBackup(JSON.stringify(merged));
    const ui = readUiData(restored);

    expect(ui.habitItems.map((h) => h.id)).toEqual(['jp', 'net', 'sleep']);
    expect(ui.jpTypeLog['2026-12-01']).toBe('reading');
    expect(ui.flashLog['2026-12-01']).toBe(7);
    expect(ui.cards.some((c) => c.nextReviewAt === '2026-12-08')).toBe(true);
  });

  it('синхронизирует досрочно открытые этапы (unlockedStages) и заметки Live Code Review (codeReviewNotes)', () => {
    const devA = seededFullState();
    const devB = seededFullState();

    const diffUnlocks = computeUiDiff(
      devA,
      'unlockedStages',
      ['plan:proj_jp28_master:pst_03', 'jp:jpst_02'],
      'dev_a',
    );
    for (const d of diffUnlocks) devA.docs[d.id] = d;

    const diffNotes = computeUiDiff(
      devB,
      'codeReviewNotes',
      { cr5: 'Captive Dependency AppDbContext в BackgroundService + нет SKIP LOCKED' },
      'dev_b',
    );
    for (const d of diffNotes) devB.docs[d.id] = d;

    const merged = mergeStates(devA, devB);
    const restored = parseBackup(JSON.stringify(merged));
    expect(fingerprint(restored)).toBe(fingerprint(merged));

    const ui = readUiData(restored);
    expect(ui.unlockedStages).toEqual(['plan:proj_jp28_master:pst_03', 'jp:jpst_02']);
    expect(ui.codeReviewNotes['cr5']).toContain('Captive Dependency');
  });
});
