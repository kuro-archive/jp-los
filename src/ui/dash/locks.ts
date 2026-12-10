import type { DebtScheduleItem } from '../../data/finance';
import type { JpStage, Milestone, ProjectStage, UiData } from './data';

export interface StageLockStatus {
  readonly key: string;
  readonly locked: boolean;
  readonly manualOverride: boolean;
  readonly progressPct: number;
  readonly conditionTitle: string;
  readonly conditionProgressLabel: string;
  readonly unlockedReason?: string;
}

function stageStepPct(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 100;
}

export function remainingDebtRub(debts: readonly DebtScheduleItem[]): number {
  const minor = debts.filter((d) => !d.paid).reduce((sum, d) => sum + d.amtMinor, 0);
  return Math.round(minor / 100);
}

/**
 * Прогрессия Мастер-плана JP28 (01–08):
 * - Этап 01 открыт сразу.
 * - Этап 02 открывается при выполнении ≥ 75% шагов Этапа 01.
 * - Этап 03 открывается при выполнении ≥ 75% шагов Этапа 02 И обнулении долга Т-Банка (Остаток = 0 ₽).
 * - Этапы 04–08 открываются каскадно: когда предыдущий этап открыт и закрыт на ≥ 75% шагов.
 * Любой этап можно открыть досрочно вручную (сохраняется в UiData.unlockedStages + Gist).
 */
export function computePlanStageLocks(
  projectId: string,
  stages: readonly ProjectStage[],
  data: Pick<UiData, 'debts' | 'unlockedStages' | 'milestones'>,
): Readonly<Record<string, StageLockStatus>> {
  const result: Record<string, StageLockStatus> = {};
  const debtLeft = remainingDebtRub(data.debts);
  const debtPaidCnt = data.debts.filter((d) => d.paid).length;
  const debtTotalCnt = Math.max(1, data.debts.length);
  const m2Done = data.milestones.some((m: Milestone) => m.id === 'm2' && m.done);
  const debtZero = debtLeft <= 0 || m2Done;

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
    };
    prevOpen = isOpen;
  });

  return result;
}

/**
 * Прогрессия маршрута Японского 0 → N5 → N4 → N3 (01–04):
 * - Этап 01 (Кана и ритм) открыт сразу.
 * - Этап 02 (JLPT N5) открывается после закрытия Этапа 01 на ≥ 80%.
 * - Этап 03 (JLPT N4 · CoE) открывается после сдачи N5 (шаг jp2_8 / веха m5 или ≥ 80% Этапа 02).
 * - Этап 04 (JLPT N3) открывается после сдачи N4 (шаг jp3_8 / веха m6 или ≥ 80% Этапа 03).
 */
export function computeJpStageLocks(
  stages: readonly JpStage[],
  data: Pick<UiData, 'unlockedStages' | 'milestones'>,
): Readonly<Record<string, StageLockStatus>> {
  const result: Record<string, StageLockStatus> = {};
  const m5Done = data.milestones.some((m) => m.id === 'm5' && m.done);
  const m6Done = data.milestones.some((m) => m.id === 'm6' && m.done);
  let prevOpen = true;

  stages.forEach((st, idx) => {
    const key = `jp:${st.id}`;
    const manualOverride = data.unlockedStages.includes(key);

    if (idx === 0) {
      result[st.id] = {
        key,
        locked: false,
        manualOverride,
        progressPct: 100,
        conditionTitle: 'Стартовый фундамент каны и ежедневного ритма — открыт сразу.',
        conditionProgressLabel: 'Открыт со старта',
      };
      prevOpen = true;
      return;
    }

    const threshold = 80;
    if (st.code === '07') {
      // Этап 07 (БЫТ · 生活) — предподготовка перед вылетом, не должна ждать пост-переездного Этапа 06.
      const st03 = stages.find((s) => s.code === '03');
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
      };
      return;
    }

    const prev = stages[idx - 1]!;
    const prevDone = prev.steps.filter((s) => s.done).length;
    const prevTotal = prev.steps.length;
    const prevPct = stageStepPct(prevDone, prevTotal);

    let examPassed = false;
    let conditionTitle = `Откроется после завершения этапа «${prev.short}» на ≥ ${threshold}%.`;
    if (st.code === '02') {
      conditionTitle = 'Откроется после закрытия Этапа 01 (Хирагана, Катакана и ритм Anki) на ≥ 80%.';
    } else if (st.code === '03') {
      examPassed = prev.steps.some((s) => s.id === 'jp2_8' && s.done) || m5Done;
      conditionTitle = 'Откроется после закрытия JLPT N5 (≥ 80% шагов Этапа 02 или отметка о сдаче N5).';
    } else if (st.code === '04') {
      examPassed = prev.steps.some((s) => s.id === 'jp3_8' && s.done) || m6Done;
      conditionTitle = 'Откроется после закрытия JLPT N4 · CoE (≥ 80% шагов Этапа 03 или сдача N4).';
    }

    const naturalOpen = prevOpen && (prevPct >= threshold || examPassed);
    const isOpen = naturalOpen || manualOverride;
    const ratioPct = examPassed ? 100 : Math.min(100, Math.round((prevPct / threshold) * 100));

    result[st.id] = {
      key,
      locked: !isOpen,
      manualOverride,
      progressPct: naturalOpen ? 100 : ratioPct,
      conditionTitle,
      conditionProgressLabel: `Этап ${prev.code} (${prev.short}): ${prevDone}/${prevTotal} шагов (${prevPct}% из ${threshold}%)`,
      unlockedReason: manualOverride && !naturalOpen ? 'Открыто досрочно вручную' : 'Рубеж пройден',
    };
    prevOpen = isOpen;
  });

  return result;
}
