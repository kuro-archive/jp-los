import { CardTitle } from './CardTitle';
import { totalJpHours, type CustomList, type UiData } from './data';
import { dispatchSearchTarget, type SearchDeepTarget } from './globalSearch';
import type { MoneyPort, SectionId } from './model';

const COE_TARGET_JPY = 2_000_000;
/** Стартовая база графика Т-Банка (74 564 ₽ в копейках из defaultDebts). */
const INITIAL_TBANK_DEBT_MINOR = 7_456_400;
const PACKING_LIST_ID = 'list_pack_jp';
const PACKING_TITLE_RE = /чемодан|(?:сбор|документ).*япон/i;

const ratio = (a: number, b: number): number => (b > 0 ? Math.max(0, Math.min(1, a / b)) : 0);

/** Честный процент без ложных 0% при начатом прогрессе и без преждевременных 100%. */
export function formatReadinessPct(progress: number): string {
  if (progress <= 0) return '0%';
  if (progress >= 1) return '100%';
  const rounded = Math.round(progress * 100);
  return `${Math.min(99, Math.max(1, rounded))}%`;
}

export function findPackingList(lists: readonly CustomList[]): CustomList | undefined {
  const active = lists.filter((l) => !l.archived);
  return (
    active.find((l) => l.id === PACKING_LIST_ID) ??
    active.find((l) => PACKING_TITLE_RE.test(l.title))
  );
}

export interface ReadinessRow {
  readonly key: 'coe' | 'debt' | 'japanese' | 'milestones' | 'packing';
  readonly section: SectionId;
  readonly title: string;
  readonly detail: string;
  readonly progress: number | null;
  readonly rightLabel: string;
  readonly deepTarget?: SearchDeepTarget;
}

export interface JapanReadinessModel {
  readonly overallPct: number | null;
  readonly overallLabel: string;
  readonly rows: readonly ReadinessRow[];
}

export function computeJapanReadiness(
  data: UiData,
  money: Pick<MoneyPort, 'connected' | 'view'>,
): JapanReadinessModel {
  const { balance, lastShift } = money.view;

  // 1. Копилка CoE: ¥ из ¥2 000 000
  const savingsJpy = Math.max(0, Math.round(balance.savingsJpy));
  const coeProgress = money.connected ? ratio(savingsJpy, COE_TARGET_JPY) : null;
  const coeRow: ReadinessRow = {
    key: 'coe',
    section: 'finance',
    title: 'Копилка CoE → ¥2M',
    detail: money.connected
      ? savingsJpy >= COE_TARGET_JPY
        ? `¥${savingsJpy.toLocaleString('ru-RU')} из ¥2\u00a0000\u00a0000 · порог закрыт ✓`
        : `¥${savingsJpy.toLocaleString('ru-RU')} из ¥2\u00a0000\u00a0000`
      : 'Данные загружаются…',
    progress: coeProgress,
    rightLabel: coeProgress === null ? '↗' : `${formatReadinessPct(coeProgress)} ↗`,
  };

  // 2. Закрытие долга Т-Банка: 74 564 ₽ → 0
  const scheduleTotal = data.debts.reduce((sum, item) => sum + Math.max(0, item.amtMinor), 0);
  const remaining = Math.max(0, balance.debtMinor);
  const debtBaseMinor = Math.max(INITIAL_TBANK_DEBT_MINOR, scheduleTotal, remaining);
  const debtProgress = !money.connected
    ? null
    : remaining === 0
      ? 1
      : ratio(debtBaseMinor - remaining, debtBaseMinor);
  const shiftMinor =
    lastShift.avgShiftMinor ?? Math.round((Number(lastShift.amountText.replace(',', '.')) || 0) * 100);
  const shifts = shiftMinor > 0 && remaining > 0 ? Math.ceil(remaining / shiftMinor) : null;
  const baseRubLabel = `${Math.round(debtBaseMinor / 100).toLocaleString('ru-RU')} ₽`;
  const debtRow: ReadinessRow = {
    key: 'debt',
    section: 'finance',
    title: 'Долг Т-Банка → 0 ₽',
    detail: !money.connected
      ? 'Данные загружаются…'
      : remaining === 0
        ? '0 ₽ · долг полностью закрыт ✓'
        : `${balance.debtLabel} из ${baseRubLabel}${shifts === null ? '' : ` · ≈ ${shifts} смен`}`,
    progress: debtProgress,
    rightLabel: debtProgress === null ? '↗' : `${formatReadinessPct(debtProgress)} ↗`,
  };

  // 3. Японский: 7 этапов / 51 шаг + часы до 950 ч
  const totalStages = data.jpStages.length;
  const doneStages = data.jpStages.filter(
    (st) => st.steps.length > 0 && st.steps.every((s) => s.done),
  ).length;
  const jpSteps = data.jpStages.flatMap((stage) => stage.steps);
  const jpStepsDone = jpSteps.filter((step) => step.done).length;
  const jpHours = totalJpHours(data);
  const jpProgress = jpSteps.length > 0 ? ratio(jpStepsDone, jpSteps.length) : ratio(jpHours, 950);
  const jpRow: ReadinessRow = {
    key: 'japanese',
    section: 'japanese',
    title: 'Японский · маршрут',
    detail: `${doneStages}/${totalStages} эт. · ${jpStepsDone}/${jpSteps.length} шаг. · ${jpHours}/950 ч`,
    progress: jpProgress,
    rightLabel: `${formatReadinessPct(jpProgress)} ↗`,
  };

  // 4. Вехи плана m1–m10
  const mTotal = data.milestones.length;
  const mDone = data.milestones.filter((m) => m.done).length;
  const nextMilestone = data.milestones.find((m) => !m.done);
  const lastMilestoneNum =
    mTotal > 0 ? Number(data.milestones[mTotal - 1]!.code) || mTotal : 10;
  const mProgress = mTotal > 0 ? ratio(mDone, mTotal) : 0;
  const milestonesRow: ReadinessRow = {
    key: 'milestones',
    section: 'projects',
    title: `Вехи плана m1–m${lastMilestoneNum}`,
    detail:
      mTotal === 0
        ? 'вехи не заданы'
        : nextMilestone === undefined
          ? `${mDone}/${mTotal} закрыто ✓`
          : `${mDone}/${mTotal} · далее ${nextMilestone.code}: ${nextMilestone.title}`,
    progress: mProgress,
    rightLabel: `${formatReadinessPct(mProgress)} ↗`,
    deepTarget: {
      kind: 'milestone',
      section: 'projects',
      id: nextMilestone?.id ?? 'milestones',
      subtab: 'milestones',
    },
  };

  // 5. Чек-лист «Сбор чемодана и документов»
  const packList = findPackingList(data.lists);
  let packingRow: ReadinessRow;
  if (packList === undefined) {
    packingRow = {
      key: 'packing',
      section: 'archive',
      title: 'Чемодан и документы',
      detail: 'список скрыт или удалён · открыть «Списки»',
      progress: null,
      rightLabel: '↗',
    };
  } else {
    const entries = packList.items.filter((item) => !item.archived);
    const entriesDone = entries.filter((item) => item.done).length;
    const nextEntry = entries.find((item) => !item.done);
    const packProgress = entries.length > 0 ? ratio(entriesDone, entries.length) : 0;
    packingRow = {
      key: 'packing',
      section: 'archive',
      title: 'Чемодан и документы',
      detail:
        entries.length === 0
          ? '0 пунктов · добавить в «Списках»'
          : nextEntry === undefined
            ? `${entriesDone}/${entries.length} собрано ✓`
            : `${entriesDone}/${entries.length} · ${nextEntry.text}`,
      progress: packProgress,
      rightLabel: `${formatReadinessPct(packProgress)} ↗`,
      deepTarget: {
        kind: 'list',
        section: 'archive',
        id: packList.id,
      },
    };
  }

  const rows: readonly ReadinessRow[] = [coeRow, debtRow, jpRow, milestonesRow, packingRow];

  if (!money.connected) {
    return {
      overallPct: null,
      overallLabel: '…',
      rows,
    };
  }

  const activeTracks = rows.filter(
    (r): r is ReadinessRow & { readonly progress: number } => r.progress !== null,
  );
  const avg =
    activeTracks.length > 0
      ? activeTracks.reduce((sum, r) => sum + r.progress, 0) / activeTracks.length
      : 0;
  const allComplete = activeTracks.length > 0 && activeTracks.every((r) => r.progress >= 1);
  const overallLabel = allComplete ? '100% ✓' : formatReadinessPct(avg);
  const overallPct = allComplete
    ? 100
    : avg <= 0
      ? 0
      : Math.min(99, Math.max(1, Math.round(avg * 100)));

  return {
    overallPct,
    overallLabel,
    rows,
  };
}

export function Pulse({
  data,
  money,
  onNavigate,
}: {
  readonly data: UiData;
  readonly money: MoneyPort;
  readonly onNavigate: (id: SectionId) => void;
}) {
  const readiness = computeJapanReadiness(data, money);

  return (
    <section class="d-card pulse d-tier-analytical" aria-label="Готовность к Японии">
      <CardTitle mark="脈" text="Готовность к Японии" aside={readiness.overallLabel} />
      {readiness.rows.map((row) => (
        <button
          type="button"
          class="pulse__row"
          key={row.key}
          onClick={() => {
            if (row.deepTarget !== undefined) {
              dispatchSearchTarget(row.deepTarget);
            }
            onNavigate(row.section);
          }}
        >
          <span class="pulse__top">
            <strong>{row.title}</strong>
            <span class="pulse__pct">{row.rightLabel}</span>
          </span>
          <span class="pulse__detail">{row.detail}</span>
          <span class="pulse__track" aria-hidden="true">
            <span style={{ transform: `scaleX(${row.progress ?? 0})` }} />
          </span>
        </button>
      ))}
    </section>
  );
}
