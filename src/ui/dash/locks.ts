import type { DebtScheduleItem } from '../../data/finance';
import type { JpStage, Milestone, ProjectStage, UiData } from './data';

export interface LockRequirement {
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
}

export interface StageLockStatus {
  readonly key: string;
  readonly locked: boolean;
  readonly manualOverride: boolean;
  readonly progressPct: number;
  readonly conditionTitle: string;
  readonly conditionProgressLabel: string;
  readonly unlockedReason?: string;
  readonly requirements?: readonly LockRequirement[];
}

function stageStepPct(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 100;
}

export function remainingDebtRub(debts: readonly DebtScheduleItem[]): number {
  const minor = debts.filter((d) => !d.paid).reduce((sum, d) => sum + d.amtMinor, 0);
  return Math.round(minor / 100);
}

/**
 * Прогрессия Мастер-плана JP28 (01–10):
 * - Этап 01 открыт сразу.
 * - Этап 02 открывается при выполнении ≥ 75% шагов Этапа 01.
 * - Этап 03 открывается при выполнении ≥ 75% шагов Этапа 02 И обнулении долга Т-Банка (Остаток = 0 ₽).
 * - Этапы 04–07, 09–10 открываются каскадно: когда предыдущий этап открыт и закрыт на ≥ 75% шагов.
 * - Этап 08 открывается при ≥ 75% шагов Этапа 07 И подтверждении вылета в Японию (s7_5 или m8).
 * Любой этап можно открыть досрочно вручную (сохраняется в UiData.unlockedStages + Gist).
 */
export function computePlanStageLocks(
  projectId: string,
  stages: readonly ProjectStage[],
  data: Pick<UiData, 'debts' | 'unlockedStages' | 'milestones'>,
  liveDebtMinor?: number,
): Readonly<Record<string, StageLockStatus>> {
  const result: Record<string, StageLockStatus> = {};
  const scheduleDebtRub = remainingDebtRub(data.debts);
  const liveDebtRub =
    liveDebtMinor !== undefined && Number.isFinite(liveDebtMinor)
      ? Math.max(0, Math.round(liveDebtMinor / 100))
      : 0;
  const debtLeft =
    liveDebtMinor !== undefined ? Math.max(scheduleDebtRub, liveDebtRub) : scheduleDebtRub;
  const debtPaidCnt = data.debts.filter((d) => d.paid).length;
  const debtTotalCnt = Math.max(1, data.debts.length);
  const debtZero = debtLeft <= 0;
  const m8Done = data.milestones.some((m: Milestone) => m.id === 'm8' && m.done);

  let prevOpen = true;

  stages.forEach((st, idx) => {
    const key = `plan:${projectId}:${st.id}`;
    const manualOverride = data.unlockedStages.includes(key);

    if (idx === 0 || projectId !== 'proj_jp28_master') {
      result[st.id] = {
        key,
        locked: false,
        manualOverride,
        progressPct: 100,
        conditionTitle: st.unlockRule ?? 'Стартовый этап — открыт сразу.',
        conditionProgressLabel: 'Открыт со старта',
        requirements: [],
      };
      prevOpen = true;
      return;
    }

    const prev = stages[idx - 1]!;
    const prevDone = prev.steps.filter((s) => s.done).length;
    const prevTotal = prev.steps.length;
    const prevPct = stageStepPct(prevDone, prevTotal);
    const threshold = 75;
    const prevMet = prevOpen && prevPct >= threshold;
    const prevDetail = prevOpen
      ? `${prevDone}/${prevTotal} шагов (${prevPct}%)`
      : `${prevDone}/${prevTotal} (${prevPct}% · Этап ${prev.code} ещё закрыт)`;

    if (st.code === '03') {
      const stepRatio = Math.min(1, prevPct / threshold);
      const debtRatio = debtZero ? 1 : debtPaidCnt / debtTotalCnt;
      const combinedPct = Math.round(((stepRatio + debtRatio) / 2) * 100);
      const naturalOpen = prevMet && debtZero;
      const isOpen = naturalOpen || manualOverride;

      result[st.id] = {
        key,
        locked: !isOpen,
        manualOverride,
        progressPct: naturalOpen ? 100 : combinedPct,
        conditionTitle:
          st.unlockRule ??
          `Закрыть Этап ${prev.code} (≥ ${threshold}%) и обнулить долг Т-Банка (Остаток = 0 ₽).`,
        conditionProgressLabel: `Этап ${prev.code}: ${prevDone}/${prevTotal} (${prevPct}%) · Долг Т-Банка: ${
          debtZero ? '0 ₽ ✓' : `осталось ${debtLeft.toLocaleString('ru-RU')} ₽`
        }`,
        unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Условие выполнено',
        requirements: [
          {
            label: `Этап ${prev.code} ≥ ${threshold}%`,
            met: prevMet,
            detail: prevDetail,
          },
          {
            label: 'Долг Т-Банка = 0 ₽',
            met: debtZero,
            detail: debtZero ? '0 ₽' : `осталось ${debtLeft.toLocaleString('ru-RU')} ₽`,
          },
        ],
      };
      prevOpen = isOpen;
      return;
    }

    if (st.code === '08') {
      const s75Done = prev.steps.some((s) => s.id === 's7_5' && s.done);
      const departureConfirmed = s75Done || m8Done;
      const stepRatio = Math.min(1, prevPct / threshold);
      const depRatio = departureConfirmed ? 1 : 0;
      const combinedPct = Math.round(((stepRatio + depRatio) / 2) * 100);
      const naturalOpen = prevMet && departureConfirmed;
      const isOpen = naturalOpen || manualOverride;

      result[st.id] = {
        key,
        locked: !isOpen,
        manualOverride,
        progressPct: naturalOpen ? 100 : combinedPct,
        conditionTitle:
          st.unlockRule ??
          `Закрыть Этап ${prev.code} (≥ ${threshold}%) и подтвердить вылет в Японию (шаг s7_5 или веха m8).`,
        conditionProgressLabel: `Этап ${prev.code}: ${prevDone}/${prevTotal} (${prevPct}% из ${threshold}%) · Вылет (s7_5 / m8): ${
          departureConfirmed ? 'подтверждён ✓' : 'не отмечен'
        }`,
        unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Условие выполнено',
        requirements: [
          {
            label: `Этап ${prev.code} ≥ ${threshold}%`,
            met: prevMet,
            detail: prevDetail,
          },
          {
            label: 'Вылет в Японию (s7_5 или веха m8)',
            met: departureConfirmed,
            detail: departureConfirmed ? 'подтверждён' : 'ожидается отметка s7_5 или m8',
          },
        ],
      };
      prevOpen = isOpen;
      return;
    }

    const ratioPct = Math.min(100, Math.round((prevPct / threshold) * 100));
    const naturalOpen = prevMet;
    const isOpen = naturalOpen || manualOverride;

    result[st.id] = {
      key,
      locked: !isOpen,
      manualOverride,
      progressPct: naturalOpen ? 100 : ratioPct,
      conditionTitle:
        st.unlockRule ?? `Откроется после прохождения Этапа ${prev.code} минимум на ${threshold}%.`,
      conditionProgressLabel: `Этап ${prev.code}: закрыто ${prevDone}/${prevTotal} шагов (${prevPct}% из ${threshold}%)`,
      unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Условие выполнено',
      requirements: [
        {
          label: `Этап ${prev.code} ≥ ${threshold}%`,
          met: prevMet,
          detail: prevDetail,
        },
      ],
    };
    prevOpen = isOpen;
  });

  return result;
}

const JP_CHAIN_PREV: Readonly<Record<string, string>> = {
  '02': '01',
  '03': '02',
  '04': '03',
  '05': '04',
  '06': '05',
};

const JP_EVAL_ORDER = ['01', '02', '03', '04', '05', '06', '07'] as const;

/**
 * Прогрессия маршрута Японского 0 → N5 → N4 → N3 → N2 + БЫТ (01–07):
 * - Этап 01 (Кана и ритм) открыт сразу.
 * - Этапы 02→03→04→05→06 вычисляются строго по `code` (независимо от порядка массива):
 *   - 02: ≥ 80% Этапа 01.
 *   - 03 (N4): ≥ 80% Этапа 02 или сдача N5 (jp2_8 / m5).
 *   - 04 (N3): ≥ 80% Этапа 03 или сдача N4 (jp3_8 / m6).
 *   - 05 (N2), 06 (IT · 敬語): ≥ 80% предыдущего этапа цепочки (04 → 05 → 06).
 * - Этап 07 (БЫТ · 生活) открывается от Этапа 03 / вехи m6 независимо от 05–06.
 */
export function computeJpStageLocks(
  stages: readonly JpStage[],
  data: Pick<UiData, 'unlockedStages' | 'milestones'>,
): Readonly<Record<string, StageLockStatus>> {
  const result: Record<string, StageLockStatus> = {};
  const m5Done = data.milestones.some((m) => m.id === 'm5' && m.done);
  const m6Done = data.milestones.some((m) => m.id === 'm6' && m.done);
  const threshold = 80;

  const byCode = new Map<string, JpStage>();
  for (const st of stages) {
    byCode.set(st.code, st);
  }
  const openByCode = new Map<string, boolean>();

  const evaluateStage = (st: JpStage, prevStage: JpStage | undefined, prevIsOpen: boolean): void => {
    const key = `jp:${st.id}`;
    const manualOverride = data.unlockedStages.includes(key);

    if (st.code === '01' || prevStage === undefined) {
      result[st.id] = {
        key,
        locked: false,
        manualOverride,
        progressPct: 100,
        conditionTitle: 'Стартовый фундамент каны и ежедневного ритма — открыт сразу.',
        conditionProgressLabel: 'Открыт со старта',
        requirements: [],
      };
      openByCode.set(st.code, true);
      return;
    }

    if (st.code === '07') {
      const st03 = byCode.get('03');
      const st03Done = st03 ? st03.steps.filter((s) => s.done).length : 0;
      const st03Total = st03 ? st03.steps.length : 1;
      const st03Pct = stageStepPct(st03Done, st03Total);
      const naturalOpen = m6Done || st03Pct >= threshold;
      const isOpen = naturalOpen || manualOverride;
      result[st.id] = {
        key,
        locked: !isOpen,
        manualOverride,
        progressPct: naturalOpen ? 100 : Math.min(100, Math.round((st03Pct / threshold) * 100)),
        conditionTitle: 'Откроется после закрытия JLPT N4 · CoE (веха m6 или ≥ 80% Этапа 03).',
        conditionProgressLabel: `Этап 03 (N4): ${st03Done}/${st03Total} шагов (${st03Pct}% из ${threshold}%)`,
        unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Рубеж пройден',
        requirements: [
          {
            label: 'Этап 03 (N4) ≥ 80% или веха m6',
            met: naturalOpen,
            detail: m6Done ? 'Веха m6 ✓' : `${st03Done}/${st03Total} шагов (${st03Pct}%)`,
          },
        ],
      };
      openByCode.set(st.code, isOpen);
      return;
    }

    const prevDone = prevStage.steps.filter((s) => s.done).length;
    const prevTotal = prevStage.steps.length;
    const prevPct = stageStepPct(prevDone, prevTotal);

    let examPassed = false;
    let conditionTitle = `Откроется после завершения этапа «${prevStage.short}» на ≥ ${threshold}%.`;
    let reqLabel = `Этап ${prevStage.code} ≥ ${threshold}%`;
    if (st.code === '02') {
      conditionTitle = 'Откроется после закрытия Этапа 01 (Хирагана, Катакана и ритм Anki) на ≥ 80%.';
      reqLabel = 'Этап 01 ≥ 80%';
    } else if (st.code === '03') {
      examPassed = prevStage.steps.some((s) => s.id === 'jp2_8' && s.done) || m5Done;
      conditionTitle = 'Откроется после закрытия JLPT N5 (≥ 80% шагов Этапа 02 или отметка о сдаче N5).';
      reqLabel = 'Этап 02 ≥ 80% или сдача JLPT N5 (jp2_8 / m5)';
    } else if (st.code === '04') {
      examPassed = prevStage.steps.some((s) => s.id === 'jp3_8' && s.done) || m6Done;
      conditionTitle = 'Откроется после закрытия JLPT N4 · CoE (≥ 80% шагов Этапа 03 или сдача N4).';
      reqLabel = 'Этап 03 ≥ 80% или сдача JLPT N4 (jp3_8 / m6)';
    }

    const naturalOpen = prevIsOpen && (prevPct >= threshold || examPassed);
    const isOpen = naturalOpen || manualOverride;
    const ratioPct = examPassed ? 100 : Math.min(100, Math.round((prevPct / threshold) * 100));

    result[st.id] = {
      key,
      locked: !isOpen,
      manualOverride,
      progressPct: naturalOpen ? 100 : ratioPct,
      conditionTitle,
      conditionProgressLabel: `Этап ${prevStage.code} (${prevStage.short}): ${prevDone}/${prevTotal} шагов (${prevPct}% из ${threshold}%)`,
      unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Рубеж пройден',
      requirements: [
        {
          label: reqLabel,
          met: naturalOpen,
          detail: examPassed
            ? 'Экзамен отмечен ✓'
            : prevIsOpen
              ? `${prevDone}/${prevTotal} шагов (${prevPct}%)`
              : `${prevDone}/${prevTotal} (${prevPct}% · Этап ${prevStage.code} ещё закрыт)`,
        },
      ],
    };
    openByCode.set(st.code, isOpen);
  };

  for (const code of JP_EVAL_ORDER) {
    const st = byCode.get(code);
    if (!st) continue;
    if (code === '01') {
      evaluateStage(st, undefined, true);
    } else if (code === '07') {
      evaluateStage(st, byCode.get('03') ?? stages[0], openByCode.get('03') ?? false);
    } else {
      const prevCode = JP_CHAIN_PREV[code];
      const prevSt = prevCode ? byCode.get(prevCode) : undefined;
      const prevIsOpen = prevCode ? (openByCode.get(prevCode) ?? false) : true;
      evaluateStage(st, prevSt, prevIsOpen);
    }
  }

  stages.forEach((st, idx) => {
    if (result[st.id]) return;
    const prevSt = idx > 0 ? stages[idx - 1] : undefined;
    const prevIsOpen = prevSt ? !result[prevSt.id]?.locked : true;
    evaluateStage(st, prevSt, prevIsOpen);
  });

  return result;
}
