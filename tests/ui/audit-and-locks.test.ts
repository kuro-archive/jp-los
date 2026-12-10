import { describe, expect, it } from 'vitest';
import {
  CAREER_CHANNELS,
  CAREER_HR_SCRIPTS,
  CAREER_LAUNCH_STEPS,
  CAREER_TEMPLATES,
  type CareerTrack,
} from '../../src/data/career';
import { defaultDebts } from '../../src/data/finance';
import { defaultJpStages } from '../../src/data/japanese';
import {
  defaultMilestones,
  defaultPlanStages,
  emergencyProtocols,
  shortWindows,
} from '../../src/data/plan';
import { defaultSubjects } from '../../src/data/study';
import {
  DEFAULT_JP28_PROJECT,
  DEFAULT_JP_STAGES,
  EMPTY_DATA,
  type Setter,
  type UiData,
} from '../../src/ui/dash/data';
import { computeJpStageLocks, computePlanStageLocks } from '../../src/ui/dash/locks';
import { toggleJpStep, toggleMilestone, toggleStep } from '../../src/ui/dash/ops';

declare const process: { cwd(): string };
interface Fs {
  readFileSync(p: string, enc: 'utf8'): string;
}
interface Path {
  join(...parts: string[]): string;
}
const fsModule = 'node:fs';
const pathModule = 'node:path';
const fs = (await import(/* @vite-ignore */ fsModule)) as Fs;
const path = (await import(/* @vite-ignore */ pathModule)) as Path;

const ROOT = process.cwd();
const readRepo = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

function createStore(initial: UiData = EMPTY_DATA): {
  readonly getData: () => UiData;
  readonly set: Setter;
} {
  let state: UiData = initial;
  const set: Setter = (key, next) => {
    const prev = state[key];
    const resolved =
      typeof next === 'function' ? (next as (p: UiData[typeof key]) => UiData[typeof key])(prev) : next;
    state = { ...state, [key]: resolved };
  };
  return { getData: () => state, set };
}

function nthWeekdayUtc(startYmd: string, count: number): Date {
  const [y, m, d] = startYmd.split('-').map(Number);
  const cur = new Date(Date.UTC(y!, m! - 1, d!));
  let seen = 0;
  for (;;) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      seen++;
      if (seen === count) return cur;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
}

describe('R2 Аудит: согласованность финансов, дат, счётчиков, часов и каналов', () => {
  it('defaultDebts: сумма 7 456 400 (74 564 ₽), d5 = 2027-02-09 после d6, январский кластер 28 086 ₽, без "(досрочно в янв.)"', () => {
    const totalMinor = defaultDebts.reduce((sum, d) => sum + d.amtMinor, 0);
    expect(totalMinor).toBe(7_456_400);

    const d5Idx = defaultDebts.findIndex((d) => d.id === 'd5');
    const d6Idx = defaultDebts.findIndex((d) => d.id === 'd6');
    const d5 = defaultDebts[d5Idx]!;
    expect(d5.due).toBe('2027-02-09');
    expect(d5.deadlineLabel).toContain('09.02.2027');
    expect(d5Idx).toBeGreaterThan(d6Idx);
    expect(defaultDebts[d6Idx]!.due).toBe('2027-02-06');

    const janMinor = ['d2', 'd3', 'd4']
      .map((id) => defaultDebts.find((d) => d.id === id)!.amtMinor)
      .reduce((a, b) => a + b, 0);
    expect(janMinor).toBe(2_808_600);

    for (const id of ['d6', 'd7', 'd8', 'd9', 'd10']) {
      const item = defaultDebts.find((d) => d.id === id)!;
      expect(item.title, id).not.toContain('(досрочно в янв.)');
    }

    const s1_2 = defaultPlanStages.flatMap((st) => st.steps).find((s) => s.id === 's1_2')!;
    expect(s1_2.guide).toContain('28 086');
    expect(s1_2.guide).not.toContain('26 400');
  });

  it('plan.ts: суммы платежей в s2_1/s2_2/sw1 совпадают с finance.ts', () => {
    const steps = new Map(defaultPlanStages.flatMap((st) => st.steps.map((s) => [s.id, s] as const)));
    const s2_1 = steps.get('s2_1')!;
    const s2_2 = steps.get('s2_2')!;
    const sw1 = shortWindows.find((w) => w.id === 'sw1')!;

    for (const amt of ['4 140', '19 744', '4 202', '21 574']) {
      expect(s2_1.guide).toContain(amt);
    }
    expect(s2_2.guide).toContain('16 464');
    expect(sw1.desc).toContain('19 744');
  });

  it('shortWindows: sw2/sw3/sw5 охватывают ровно 5 рабочих дней (без вылета на Сб/Вс)', () => {
    const checks = [
      { id: 'sw2', expectedEndDate: 29 },
      { id: 'sw3', expectedEndDate: 13 },
      { id: 'sw5', expectedEndDate: 29 },
    ] as const;

    for (const { id, expectedEndDate } of checks) {
      const win = shortWindows.find((w) => w.id === id)!;
      const [y, m, d] = win.start.split('-').map(Number);
      const startDow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
      expect(startDow, `${id} start weekday`).not.toBe(0);
      expect(startDow, `${id} start weekday`).not.toBe(6);

      const fifthWorkday = nthWeekdayUtc(win.start, 5);
      expect(fifthWorkday.getUTCDay(), `${id} 5th workday`).not.toBe(0);
      expect(fifthWorkday.getUTCDay(), `${id} 5th workday`).not.toBe(6);
      expect(fifthWorkday.getUTCDate(), `${id} end day`).toBe(expectedEndDate);
      expect(win.title).toContain(String(expectedEndDate));
    }
  });

  it('plan.ts: unlockRule для этапов 02..10 явно указывает порог 75%', () => {
    for (const st of defaultPlanStages) {
      if (st.code === '01') continue;
      expect(st.unlockRule, `Stage ${st.code}`).toContain('75%');
    }
  });

  it('устаревшие счётчики и согласованные списки обновлены по всему проекту', () => {
    const cl3 = CAREER_LAUNCH_STEPS.find((s) => s.id === 'cl_3')!;
    expect(cl3.guide).toContain('362');
    expect(cl3.guide).not.toContain('186');

    const em3 = emergencyProtocols.find((e) => e.id === 'em3')!;
    expect(em3.steps).toContain('16 кейсов');
    expect(em3.steps).not.toMatch(/(?<!\d)6 кейсов/);

    const st01 = defaultPlanStages.find((st) => st.code === '01')!;
    expect(st01.summary).toContain('9 блоков .NET');
    expect(st01.summary).toContain('5 учебных CRUD-сайтов на ASP.NET Core');
    const s1_4 = st01.steps.find((s) => s.id === 's1_4')!;
    expect(s1_4.title).toContain('5 учебных CRUD-сайтов на ASP.NET Core');

    const planHeader = readRepo('src', 'data', 'plan.ts').split('\n')[0] ?? '';
    expect(planHeader).toContain('10 этапов');
    const jpHeader = readRepo('src', 'data', 'japanese.ts').split('\n')[0] ?? '';
    expect(jpHeader).toContain('7 этапов, 51 шаг');

    const dotnetScreen = readRepo('src', 'ui', 'dash', 'screens', 'DotnetScreen.tsx');
    expect(dotnetScreen).toContain('362+');
    const projectsScreen = readRepo('src', 'ui', 'dash', 'screens', 'ProjectsScreen.tsx');
    expect(projectsScreen).toContain('10 этапов');

    const s2_4 = defaultPlanStages.flatMap((st) => st.steps).find((s) => s.id === 's2_4')!;
    expect(s2_4.guide).toContain('@rabotacschap');
    expect(s2_4.guide).toContain('@back_rabota');
    expect(s2_4.guide).not.toContain('@dotnet_jobs');
    expect(s2_4.guide).not.toContain('@runello_rus_c');
    expect(CAREER_CHANNELS.reduce((n, g) => n + g.items.length, 0)).toBe(23);
  });

  it('japanese.ts: Этапы 05–07 хронологически не пересекаются, а targetHours строго монотонен в [01..04, 07, 05, 06]', () => {
    expect(defaultJpStages.map((s) => s.code)).toEqual(['01', '02', '03', '04', '07', '05', '06']);

    for (let i = 1; i < defaultJpStages.length; i++) {
      const prev = defaultJpStages[i - 1]!;
      const curr = defaultJpStages[i]!;
      expect(curr.targetHours, `${prev.code} -> ${curr.code}`).toBeGreaterThan(prev.targetHours);
    }

    const st05 = defaultJpStages.find((s) => s.code === '05')!;
    const st06 = defaultJpStages.find((s) => s.code === '06')!;
    const st07 = defaultJpStages.find((s) => s.code === '07')!;
    expect(st07.date).toBe('Авг 28–Мар 29');
    expect(st05.date).toBe('Окт 28–Июл 29');
    expect(st06.date).toBe('Авг 29–Мар 30');
  });

  it('career.ts: все CAREER_TEMPLATES (tpl_a..g) и CAREER_HR_SCRIPTS (hr_q1..q9) имеют валидный track и разделение Мир А / Мир Б', () => {
    const validTracks: ReadonlySet<CareerTrack> = new Set(['ru-middle', 'jp-senior']);
    expect(CAREER_TEMPLATES.map((t) => t.id)).toEqual([
      'tpl_a',
      'tpl_b',
      'tpl_c',
      'tpl_d',
      'tpl_e',
      'tpl_f',
      'tpl_g',
    ]);
    for (const tpl of CAREER_TEMPLATES) {
      expect(validTracks.has(tpl.track), tpl.id).toBe(true);
      if (['tpl_a', 'tpl_b', 'tpl_c', 'tpl_d', 'tpl_e'].includes(tpl.id)) {
        expect(tpl.track).toBe('ru-middle');
      } else {
        expect(tpl.track).toBe('jp-senior');
      }
    }

    expect(CAREER_HR_SCRIPTS.map((h) => h.id)).toEqual([
      'hr_q1',
      'hr_q2',
      'hr_q3',
      'hr_q4',
      'hr_q5',
      'hr_q6',
      'hr_q7',
      'hr_q8',
      'hr_q9',
    ]);
    for (const hr of CAREER_HR_SCRIPTS) {
      expect(validTracks.has(hr.track), hr.id).toBe(true);
      if (['hr_q1', 'hr_q2', 'hr_q3', 'hr_q4', 'hr_q5'].includes(hr.id)) {
        expect(hr.track).toBe('ru-middle');
      } else {
        expect(hr.track).toBe('jp-senior');
      }
    }

    const hrQ2 = CAREER_HR_SCRIPTS.find((h) => h.id === 'hr_q2')!;
    const s3_2 = defaultPlanStages.flatMap((st) => st.steps).find((s) => s.id === 's3_2')!;
    const subjDiploma = defaultSubjects.find((s) => s.id === 'subj_diploma')!;
    expect(hrQ2.a).toContain('Легенда «Мира А»');
    expect(s3_2.title).toContain('[Мир Б]');
    expect(subjDiploma.note).toContain('[Мир Б]');
  });
});

describe('R2 Автосинхронизация экзаменов, вех и шагов в ops.ts', () => {
  const findMasterStepDone = (data: UiData, stepId: string): boolean =>
    data.projects
      .find((p) => p.id === 'proj_jp28_master')!
      .stages!.flatMap((st) => st.steps)
      .find((s) => s.id === stepId)!.done;

  const findJpStepDone = (data: UiData, stepId: string): boolean =>
    data.jpStages.flatMap((st) => st.steps).find((s) => s.id === stepId)!.done;

  const findMilestone = (data: UiData, id: string) => data.milestones.find((m) => m.id === id)!;

  it('toggleJpStep синхронизирует jp2_8 → m5 & s3_5, jp3_8 → m6 & s4_1, jp4_7 → s7_1 (с today и без today)', () => {
    const store = createStore();

    toggleJpStep(store.set, 'jpst_02', 'jp2_8', '2027-07-04');
    expect(findJpStepDone(store.getData(), 'jp2_8')).toBe(true);
    expect(findMilestone(store.getData(), 'm5').done).toBe(true);
    expect(findMilestone(store.getData(), 'm5').date).toBe('2027-07-04');
    expect(findMasterStepDone(store.getData(), 's3_5')).toBe(true);

    // Обратное переключение без явного today
    toggleJpStep(store.set, 'jpst_02', 'jp2_8');
    expect(findJpStepDone(store.getData(), 'jp2_8')).toBe(false);
    expect(findMilestone(store.getData(), 'm5').done).toBe(false);
    expect(findMilestone(store.getData(), 'm5').date).toBe('');
    expect(findMasterStepDone(store.getData(), 's3_5')).toBe(false);

    // jp3_8 без явного today
    toggleJpStep(store.set, 'jpst_03', 'jp3_8');
    expect(findJpStepDone(store.getData(), 'jp3_8')).toBe(true);
    expect(findMilestone(store.getData(), 'm6').done).toBe(true);
    expect(findMilestone(store.getData(), 'm6').date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(findMasterStepDone(store.getData(), 's4_1')).toBe(true);

    // jp4_7 -> s7_1
    toggleJpStep(store.set, 'jpst_04', 'jp4_7', '2028-07-02');
    expect(findJpStepDone(store.getData(), 'jp4_7')).toBe(true);
    expect(findMasterStepDone(store.getData(), 's7_1')).toBe(true);

    toggleJpStep(store.set, 'jpst_04', 'jp4_7');
    expect(findJpStepDone(store.getData(), 'jp4_7')).toBe(false);
    expect(findMasterStepDone(store.getData(), 's7_1')).toBe(false);
  });

  it('toggleStep на proj_jp28_master синхронизирует s3_5/s4_1/s7_1/s7_5, и НЕ трогает при другом projectId', () => {
    const store = createStore();

    toggleStep(store.set, 'proj_jp28_master', 's3_5', 'pst_03', '2027-07-04');
    expect(findMasterStepDone(store.getData(), 's3_5')).toBe(true);
    expect(findJpStepDone(store.getData(), 'jp2_8')).toBe(true);
    expect(findMilestone(store.getData(), 'm5').done).toBe(true);
    expect(findMilestone(store.getData(), 'm5').date).toBe('2027-07-04');

    toggleStep(store.set, 'proj_jp28_master', 's4_1', 'pst_04');
    expect(findJpStepDone(store.getData(), 'jp3_8')).toBe(true);
    expect(findMilestone(store.getData(), 'm6').done).toBe(true);

    toggleStep(store.set, 'proj_jp28_master', 's7_1', 'pst_07');
    expect(findJpStepDone(store.getData(), 'jp4_7')).toBe(true);

    toggleStep(store.set, 'proj_jp28_master', 's7_5', 'pst_07', '2028-09-20');
    expect(findMasterStepDone(store.getData(), 's7_5')).toBe(true);
    expect(findMilestone(store.getData(), 'm8').done).toBe(true);
    expect(findMilestone(store.getData(), 'm8').date).toBe('2028-09-20');

    // Сторонний проект с теми же stepId не должен вызывать кросс-синк
    const otherStore = createStore({
      ...EMPTY_DATA,
      projects: [
        ...EMPTY_DATA.projects,
        {
          id: 'proj_custom',
          title: 'Другой проект',
          steps: [
            { id: 's3_5', text: 'Чужой шаг', done: false },
            { id: 's7_5', text: 'Другой вылет', done: false },
          ],
        },
      ],
    });
    toggleStep(otherStore.set, 'proj_custom', 's3_5', undefined, '2027-01-01');
    toggleStep(otherStore.set, 'proj_custom', 's7_5', undefined, '2027-01-01');
    expect(findMilestone(otherStore.getData(), 'm5').done).toBe(false);
    expect(findMilestone(otherStore.getData(), 'm8').done).toBe(false);
    expect(findJpStepDone(otherStore.getData(), 'jp2_8')).toBe(false);
    expect(findMasterStepDone(otherStore.getData(), 's3_5')).toBe(false);
  });

  it('toggleMilestone синхронизирует m5, m6 и m8 в обе стороны', () => {
    const store = createStore();

    toggleMilestone(store.set, 'm5', '2027-07-04');
    expect(findMilestone(store.getData(), 'm5').done).toBe(true);
    expect(findJpStepDone(store.getData(), 'jp2_8')).toBe(true);
    expect(findMasterStepDone(store.getData(), 's3_5')).toBe(true);

    toggleMilestone(store.set, 'm6', '2027-12-05');
    expect(findJpStepDone(store.getData(), 'jp3_8')).toBe(true);
    expect(findMasterStepDone(store.getData(), 's4_1')).toBe(true);

    toggleMilestone(store.set, 'm8', '2028-09-22');
    expect(findMasterStepDone(store.getData(), 's7_5')).toBe(true);

    toggleMilestone(store.set, 'm8', '2028-09-22');
    expect(findMilestone(store.getData(), 'm8').done).toBe(false);
    expect(findMasterStepDone(store.getData(), 's7_5')).toBe(false);
  });
});

describe('R2 Логика замков этапов в locks.ts', () => {
  const zeroDebtData: UiData = {
    ...EMPTY_DATA,
    debts: EMPTY_DATA.debts.map((d) => ({ ...d, paid: true })),
  };

  it('Этап 08 остаётся закрытым при 83% (5/6 шагов Этапа 07 без s7_5 и без m8) и открывается при s7_5 или m8', () => {
    const stages5of6NoFlight = DEFAULT_JP28_PROJECT.stages!.map((st) => {
      if (['01', '02', '03', '04', '05', '06'].includes(st.code)) {
        return { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) };
      }
      if (st.code === '07') {
        return {
          ...st,
          steps: st.steps.map((s) => ({ ...s, done: s.id !== 's7_5' })),
        };
      }
      return st;
    });

    const locked8 = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages5of6NoFlight, zeroDebtData);
    expect(locked8['pst_07']?.locked).toBe(false);
    expect(locked8['pst_08']?.locked).toBe(true);
    expect(locked8['pst_08']?.requirements).toHaveLength(2);
    expect(locked8['pst_08']?.requirements?.[0]?.met).toBe(true);
    expect(locked8['pst_08']?.requirements?.[1]?.met).toBe(false);

    // Открывается при отметке m8
    const openByM8 = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages5of6NoFlight, {
      ...zeroDebtData,
      milestones: defaultMilestones.map((m) => (m.id === 'm8' ? { ...m, done: true } : m)),
    });
    expect(openByM8['pst_08']?.locked).toBe(false);
    expect(openByM8['pst_08']?.requirements?.[1]?.met).toBe(true);

    // Открывается при отметке s7_5 (и 5/6 шагов = 83%)
    const stagesWithS75 = DEFAULT_JP28_PROJECT.stages!.map((st) => {
      if (['01', '02', '03', '04', '05', '06'].includes(st.code)) {
        return { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) };
      }
      if (st.code === '07') {
        return {
          ...st,
          steps: st.steps.map((s) => ({ ...s, done: s.id !== 's7_6' })),
        };
      }
      return st;
    });
    const openByS75 = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stagesWithS75, zeroDebtData);
    expect(openByS75['pst_08']?.locked).toBe(false);
    expect(openByS75['pst_08']?.requirements?.every((r) => r.met)).toBe(true);

    // Открывается вручную через unlockedStages
    const manual8 = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages5of6NoFlight, {
      ...zeroDebtData,
      unlockedStages: ['plan:proj_jp28_master:pst_08'],
    });
    expect(manual8['pst_08']?.locked).toBe(false);
    expect(manual8['pst_08']?.manualOverride).toBe(true);
  });

  it('Этап 03 остаётся закрытым при debtLeft > 0, даже если веха m2 отмечена вручную', () => {
    const stages0102Done = DEFAULT_JP28_PROJECT.stages!.map((st) =>
      st.code === '01' || st.code === '02'
        ? { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) }
        : st,
    );
    const dataWithM2AndDebt: UiData = {
      ...EMPTY_DATA,
      milestones: defaultMilestones.map((m) => (m.id === 'm2' ? { ...m, done: true } : m)),
    };

    const locks = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages0102Done, dataWithM2AndDebt);
    expect(locks['pst_03']?.locked).toBe(true);
    expect(locks['pst_03']?.requirements).toHaveLength(2);
    expect(locks['pst_03']?.requirements?.[0]?.met).toBe(true);
    expect(locks['pst_03']?.requirements?.[1]?.met).toBe(false);
  });

  it('computeJpStageLocks даёт идентичный результат для Этапов 07, 05 и 06 независимо от порядка массива', () => {
    const baseStages = DEFAULT_JP_STAGES.map((st) => {
      if (['01', '02', '03', '04'].includes(st.code)) {
        return { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) };
      }
      return st;
    });
    const st05 = baseStages.find((s) => s.code === '05')!;
    const st06 = baseStages.find((s) => s.code === '06')!;
    const st07 = baseStages.find((s) => s.code === '07')!;
    const firstFour = baseStages.filter((s) => ['01', '02', '03', '04'].includes(s.code));

    const orderA = [...firstFour, st05, st06, st07]; // [01..04, 05, 06, 07]
    const orderB = [...firstFour, st07, st05, st06]; // [01..04, 07, 05, 06]

    const locksA = computeJpStageLocks(orderA, EMPTY_DATA);
    const locksB = computeJpStageLocks(orderB, EMPTY_DATA);

    for (const id of ['jpst_01', 'jpst_02', 'jpst_03', 'jpst_04', 'jpst_05', 'jpst_06', 'jpst_07']) {
      expect(locksA[id], id).toEqual(locksB[id]);
    }
    // Этап 07 открыт от Этапа 03 (100% >= 80%), Этап 05 открыт от Этапа 04 (100% >= 80%), Этап 06 закрыт (05 = 0%)
    expect(locksB['jpst_07']?.locked).toBe(false);
    expect(locksB['jpst_07']?.requirements?.[0]?.met).toBe(true);
    expect(locksB['jpst_05']?.locked).toBe(false);
    expect(locksB['jpst_06']?.locked).toBe(true);
    expect(locksB['jpst_06']?.requirements?.[0]?.met).toBe(false);
  });
});
