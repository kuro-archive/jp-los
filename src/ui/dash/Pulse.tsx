import { CardTitle } from './CardTitle';
import { codeReviewCases } from '../../data/dotnet';
import { DOTNET_BLOCK_MODULES } from '../../data/dotnet-academy';
import { JP_LESSONS } from '../../data/jp-curriculum';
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
  readonly key: 'coe' | 'debt' | 'japanese' | 'dotnet' | 'milestones' | 'packing';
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

  // 3. Японский к вылету (Этапы 01–04 + 07, 24 урока Академии и часы до 950 ч N3)
  const preStages = data.jpStages.filter((st) => st.code !== '05' && st.code !== '06');
  const activeJpStages = preStages.length > 0 ? preStages : data.jpStages;
  const jpSteps = activeJpStages.flatMap((stage) => stage.steps);
  const jpStepsDone = jpSteps.filter((step) => step.done).length;
  const jpLessonsDone = JP_LESSONS.filter((l) => Boolean(data.lessonProgress[l.id])).length;
  const jpHours = totalJpHours(data);
  const stepsRatio = jpSteps.length > 0 ? ratio(jpStepsDone, jpSteps.length) : 0;
  const lessonsRatio = JP_LESSONS.length > 0 ? ratio(jpLessonsDone, JP_LESSONS.length) : 0;
  const hoursRatio = ratio(jpHours, 950);
  const jpProgress =
    jpSteps.length > 0 ? (stepsRatio + lessonsRatio + hoursRatio) / 3 : (lessonsRatio + hoursRatio) / 2;
  const jpRow: ReadinessRow = {
    key: 'japanese',
    section: 'japanese',
    title: 'Японский → N3 (950 ч)',
    detail: `ур. ${jpLessonsDone}/${JP_LESSONS.length} · шаг. ${jpStepsDone}/${jpSteps.length} · ${jpHours}/950 ч`,
    progress: jpProgress,
    rightLabel: `${formatReadinessPct(jpProgress)} ↗`,
  };

  // 4. Middle .NET: оффер (m4 / CRM offer) или прогресс базы (9 блоков Академии + колода + Live CR)
  const netCards = data.cards.filter((c) => c.deck === 'net');
  const netKnown = netCards.filter((c) => c.known).length;
  const crDone = codeReviewCases.filter((c) => data.codeReviewDone.includes(c.id)).length;
  const netBlocksDone = DOTNET_BLOCK_MODULES.filter((m) =>
    Boolean(data.lessonProgress[m.lessonId]),
  ).length;
  const hasOffer =
    data.milestones.some((m) => m.id === 'm4' && m.done) ||
    data.crm.some((r) => r.stage === 'offer');
  const netDeckTarget = Math.max(1, Math.ceil(netCards.length * 0.85));
  const netBlocksRatio =
    DOTNET_BLOCK_MODULES.length > 0 ? ratio(netBlocksDone, DOTNET_BLOCK_MODULES.length) : 0;
  const netProgress = hasOffer
    ? 1
    : (ratio(netKnown, netDeckTarget) +
        ratio(crDone, Math.max(1, codeReviewCases.length)) +
        netBlocksRatio) /
      3;
  const dotnetRow: ReadinessRow = {
    key: 'dotnet',
    section: 'dotnet',
    title: 'Middle .NET · оффер',
    detail: hasOffer
      ? 'Оффер / веха m4 закрыта ✓'
      : `блоки ${netBlocksDone}/${DOTNET_BLOCK_MODULES.length} · карты ${netKnown}/${netCards.length} · CR ${crDone}/${codeReviewCases.length}`,
    progress: netProgress,
    rightLabel: `${formatReadinessPct(netProgress)} ↗`,
  };

  // 5. Вехи плана до вылета m1–m8 (+ постпереездные m9–m10 отдельно)
  const preMilestones = data.milestones.filter((m) => m.id !== 'm9' && m.id !== 'm10');
  const activeMilestones = preMilestones.length > 0 ? preMilestones : data.milestones;
  const postCount = Math.max(0, data.milestones.length - activeMilestones.length);
  const mTotal = activeMilestones.length;
  const mDone = activeMilestones.filter((m) => m.done).length;
  const nextMilestone = activeMilestones.find((m) => !m.done);
  const lastMilestoneNum =
    mTotal > 0 ? Number(activeMilestones[mTotal - 1]!.code) || mTotal : 8;
  const mProgress = mTotal > 0 ? ratio(mDone, mTotal) : 0;
  const milestonesRow: ReadinessRow = {
    key: 'milestones',
    section: 'projects',
    title: `Вехи до вылета m1–m${lastMilestoneNum}`,
    detail:
      mTotal === 0
        ? 'вехи не заданы'
        : nextMilestone === undefined
          ? `${mDone}/${mTotal} закрыто ✓${postCount > 0 ? ` (+${postCount} после прилёта)` : ''}`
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

  const rows: readonly ReadinessRow[] = [
    coeRow,
    debtRow,
    jpRow,
    dotnetRow,
    milestonesRow,
    packingRow,
  ];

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
  const docsTotal = data.docChecklist.length;
  const docsReady = data.docChecklist.filter(
    (d) => d.status === 'ready' || d.status === 'submitted',
  ).length;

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
      {docsTotal > 0 ? (
        <button
          type="button"
          class="pulse__doc-link"
          onClick={() => {
            dispatchSearchTarget({ kind: 'doc', section: 'projects', subtab: 'docs', id: 'docs' });
            onNavigate('projects');
          }}
        >
          <span>Пакет документов CoE и визы</span>
          <span class="d-num">
            {docsReady}/{docsTotal} ↗
          </span>
        </button>
      ) : null}
    </section>
  );
}
