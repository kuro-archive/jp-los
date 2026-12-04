import { useMemo, useState } from 'preact/hooks';
import type { DebtScheduleItem } from '../../data/finance';
import { CardTitle } from './CardTitle';
import type { SimSettings, UiData } from './data';
import type { Ymd } from './model';

const RU_MONTHS_SHORT = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

interface MonthSlot {
  readonly ym: string; // 'YYYY-MM'
  readonly label: string; // 'дек 26'
  readonly endYmd: string; // 'YYYY-MM-31'
}

function buildMonthSlots(startYm: string, endYm: string): readonly MonthSlot[] {
  const [sy = 2026, sm = 12] = startYm.split('-').map(Number);
  const [ey = 2028, em = 10] = endYm.split('-').map(Number);
  const out: MonthSlot[] = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    const mm = String(m).padStart(2, '0');
    const ym = `${y}-${mm}`;
    const label = `${RU_MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`;
    out.push({ ym, label, endYmd: `${ym}-31` });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function fmtJpyShort(v: number): string {
  if (v >= 1_000_000) {
    const m = Math.round((v / 1_000_000) * 10) / 10;
    return `¥${String(m).replace('.', ',')}M`;
  }
  if (v >= 1_000) return `¥${Math.round(v / 1_000)}k`;
  return `¥${Math.round(v)}`;
}

/* ============================================================================
 * 1) ФИНАНСЫ: Траектория к CoE ¥2M и обнулению долга (до 10.2028)
 * ========================================================================== */

export interface FinanceTrajectoryChartProps {
  readonly today: Ymd;
  readonly savingsJpy: number;
  readonly debtMinor: number;
  readonly debts: readonly DebtScheduleItem[];
  readonly sim: SimSettings;
  readonly fxRate: number;
}

interface FinPoint {
  readonly slot: MonthSlot;
  readonly jpy: number;
  readonly debtRub: number;
}

export function FinanceTrajectoryChart({
  savingsJpy,
  debtMinor,
  debts,
  sim,
  fxRate,
}: FinanceTrajectoryChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const model = useMemo(() => {
    const slots = buildMonthSlots('2026-12', '2028-10'); // 23 точки: дек 26 .. окт 28
    const safeFx = fxRate > 0 ? fxRate : 0.75;
    const unpaidScheduleRub = Math.round(
      debts.filter((d) => !d.paid).reduce((acc, d) => acc + d.amtMinor, 0) / 100,
    );
    const liveDebtRub = Math.round(debtMinor / 100);
    const startDebtRub = Math.max(liveDebtRub, unpaidScheduleRub);

    // Индекс сентября 2028 (21), старт накоплений отсчитываем назад на startMonths
    const sep28Idx = 21;
    const saveStartIdx = Math.max(1, sep28Idx - sim.startMonths + 1);

    const points: FinPoint[] = slots.map((slot, i) => {
      // Остаток долга после платежей, чей срок <= конца месяца
      let debtAtMonth = 0;
      if (startDebtRub > 0) {
        if (unpaidScheduleRub > 0) {
          const remainingAfter = Math.round(
            debts
              .filter((d) => !d.paid && d.due > slot.endYmd)
              .reduce((acc, d) => acc + d.amtMinor, 0) / 100,
          );
          const scale = startDebtRub / unpaidScheduleRub;
          debtAtMonth = i === 0 ? startDebtRub : Math.max(0, Math.round(remainingAfter * scale));
          // К марту 2027 по плану долг полностью закрывается
          if (slot.ym >= '2027-04') debtAtMonth = 0;
        } else {
          const decayMonths = Math.max(0, 3 - i);
          debtAtMonth = Math.round((startDebtRub * decayMonths) / 3);
        }
      }

      const activeSaveMonths =
        i < saveStartIdx ? 0 : Math.min(sim.startMonths, i - saveStartIdx + 1);
      const addedJpy = Math.floor((activeSaveMonths * sim.monthlySaveRub) / safeFx);
      const jpy = savingsJpy + addedJpy;

      return { slot, jpy, debtRub: debtAtMonth };
    });

    const maxJpy = Math.max(2_600_000, ...points.map((p) => p.jpy));
    const niceMaxJpy = Math.ceil(maxJpy / 500_000) * 500_000;
    const maxDebtRub = Math.max(60_000, startDebtRub);

    const coeIdx = points.findIndex((p) => p.jpy >= 2_000_000);
    const debtZeroIdx = points.findIndex((p) => p.debtRub <= 0);

    return {
      points,
      niceMaxJpy,
      maxDebtRub,
      coeIdx,
      coeMonthLabel: coeIdx >= 0 ? points[coeIdx]!.slot.label : 'после 10.28',
      debtZeroLabel: debtZeroIdx >= 0 ? points[debtZeroIdx]!.slot.label : 'в графике',
      apr28Jpy: points.find((p) => p.slot.ym === '2028-04')?.jpy ?? savingsJpy,
    };
  }, [savingsJpy, debtMinor, debts, sim, fxRate]);

  const W = 860;
  const H = 264;
  const padL = 56;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = model.points.length;

  const xAt = (i: number): number => padL + (i / Math.max(1, n - 1)) * plotW;
  const yJpy = (v: number): number => padT + plotH - (Math.min(v, model.niceMaxJpy) / model.niceMaxJpy) * plotH;
  // Долг отображаем в нижней половине графика в собственном масштабе, чтобы обе кривые читались идеально
  const yDebt = (rub: number): number =>
    padT + plotH - (Math.min(rub, model.maxDebtRub) / model.maxDebtRub) * (plotH * 0.56);

  const jpyLine = model.points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yJpy(p.jpy).toFixed(1)}`)
    .join(' ');
  const jpyArea = `${jpyLine} L${xAt(n - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${xAt(0).toFixed(
    1,
  )},${(padT + plotH).toFixed(1)} Z`;

  const debtLine = model.points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yDebt(p.debtRub).toFixed(1)}`)
    .join(' ');

  const yCoe = yJpy(2_000_000);
  const activeIdx = hoverIdx ?? (model.coeIdx >= 0 ? model.coeIdx : n - 2);
  const activePt = model.points[activeIdx]!;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(model.niceMaxJpy * r));
  const xTickIndices = [0, 3, 7, 12, 16, 21]; // дек 26, мар 27, июл 27, дек 27, апр 28, сен 28

  return (
    <section class="d-card d-chart-card">
      <div class="d-chart-head">
        <CardTitle
          mark="軌"
          text="Траектория к CoE ¥2M и обнулению долга (до 10.2028)"
          extra="d-mb-0"
        />
        <div class="d-chart-badges">
          <span class="d-chart-badge is-acc d-num">
            Порог CoE ¥2M: {model.coeMonthLabel}
          </span>
          <span class="d-chart-badge is-pos d-num">
            Долг → 0 ₽: {model.debtZeroLabel}
          </span>
        </div>
      </div>

      <div class="d-chart-legend">
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-acc" /> Накопления в иенах (¥)
        </span>
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-neg" /> Остаток долга Т-Банка (₽ → 0)
        </span>
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-line" /> Рубеж самоспонсорства CoE ¥2 000 000
        </span>
        <span class="d-chart-tooltip-inline d-num">
          <strong>{activePt.slot.label}:</strong> ¥{activePt.jpy.toLocaleString('ru-RU')} · долг{' '}
          {activePt.debtRub.toLocaleString('ru-RU')} ₽
        </span>
      </div>

      <div class="d-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
        <svg
          class="d-chart-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="График накоплений в иенах и погашения долга до октября 2028"
        >
          <defs>
            <linearGradient id="finJpyFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.34" />
              <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01" />
            </linearGradient>
          </defs>

          {/* Горизонтальная сетка и подписи оси Y */}
          {yTicks.map((tv) => {
            const y = yJpy(tv);
            return (
              <g key={tv}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  stroke-width="1"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  text-anchor="end"
                  class="d-chart-axis"
                >
                  {fmtJpyShort(tv)}
                </text>
              </g>
            );
          })}

          {/* Пунктирный порог CoE ¥2 000 000 */}
          <line
            x1={padL}
            y1={yCoe}
            x2={W - padR}
            y2={yCoe}
            stroke="var(--positive)"
            stroke-width="1.3"
            stroke-dasharray="5 5"
            opacity="0.85"
          />
          <text x={padL + 8} y={yCoe - 6} class="d-chart-note is-pos">
            CoE ¥2 000 000 · самоспонсорство (04.2028: ¥{model.apr28Jpy.toLocaleString('ru-RU')})
          </text>

          {/* Заливка и кривая иен */}
          <path d={jpyArea} fill="url(#finJpyFill)" />
          <path
            d={jpyLine}
            fill="none"
            stroke="var(--accent)"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />

          {/* Терракотовая кривая долга */}
          <path
            d={debtLine}
            fill="none"
            stroke="var(--negative)"
            stroke-width="2"
            stroke-dasharray="4 3"
            stroke-linecap="round"
          />

          {/* Точка пересечения порога CoE */}
          {model.coeIdx >= 0 ? (
            <g>
              <circle
                cx={xAt(model.coeIdx)}
                cy={yJpy(model.points[model.coeIdx]!.jpy)}
                r="5"
                fill="var(--positive)"
                stroke="var(--bg)"
                stroke-width="2"
              />
            </g>
          ) : null}

          {/* Выделенная точка при наведении / тапе */}
          <line
            x1={xAt(activeIdx)}
            y1={padT}
            x2={xAt(activeIdx)}
            y2={padT + plotH}
            stroke="rgba(255,255,255,0.16)"
            stroke-width="1"
          />
          <circle
            cx={xAt(activeIdx)}
            cy={yJpy(activePt.jpy)}
            r="4.5"
            fill="var(--accent)"
            stroke="var(--bg)"
            stroke-width="2"
          />
          <circle
            cx={xAt(activeIdx)}
            cy={yDebt(activePt.debtRub)}
            r="3.8"
            fill="var(--negative)"
            stroke="var(--bg)"
            stroke-width="1.8"
          />

          {/* Подписи месяцев на оси X */}
          {xTickIndices.map((idx) => (
            <text
              key={idx}
              x={xAt(idx)}
              y={H - 9}
              text-anchor="middle"
              class="d-chart-axis"
            >
              {model.points[idx]?.slot.label}
            </text>
          ))}

          {/* Невидимые интерактивные полосы для плавного hover / tap */}
          {model.points.map((pt, i) => {
            const stepW = plotW / n;
            return (
              <rect
                key={pt.slot.ym}
                x={xAt(i) - stepW / 2}
                y={padT}
                width={stepW}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'crosshair' }}
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      </div>
    </section>
  );
}

/* ============================================================================
 * 2) ЯПОНСКИЙ: Кривая погружения «Факт vs План» (к 950 ч до JLPT N3)
 * ========================================================================== */

export interface JapaneseImmersionChartProps {
  readonly today: Ymd;
  readonly jpLog: UiData['jpLog'];
  readonly baseMinutes: number;
  readonly avgMinsPerDay14: number;
}

interface JpChartPoint {
  readonly slot: MonthSlot;
  readonly idealHrs: number;
  readonly actualHrs: number | null;
  readonly forecastHrs: number | null;
}

// Кусочно-линейная эталонная траектория: 0ч (ноя 26) → 325ч (июл 27 N5) → 600ч (дек 27 N4) → 950ч (июл 28 N3)
function idealHoursAtIndex(idx: number): number {
  // Слоты начинаются с 2026-11 (idx 0) до 2028-07 (idx 20)
  if (idx <= 8) return Math.round((idx / 8) * 325); // июл 2027 = idx 8 -> 325ч
  if (idx <= 13) return Math.round(325 + ((idx - 8) / 5) * (600 - 325)); // дек 2027 = idx 13 -> 600ч
  return Math.round(600 + ((idx - 13) / 7) * (950 - 600)); // июл 2028 = idx 20 -> 950ч
}

export function JapaneseImmersionChart({
  today,
  jpLog,
  baseMinutes,
  avgMinsPerDay14,
}: JapaneseImmersionChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const model = useMemo(() => {
    const slots = buildMonthSlots('2026-11', '2028-07'); // 21 точка до экзамена N3 (07.2028)
    const todayYm = today.slice(0, 7);
    const currentIdx = Math.max(
      0,
      Math.min(
        slots.length - 1,
        slots.findIndex((s) => s.ym === todayYm) >= 0
          ? slots.findIndex((s) => s.ym === todayYm)
          : 1,
      ),
    );

    const logEntries: ReadonlyArray<readonly [string, number]> = Object.entries(jpLog).filter(
      (entry): entry is [string, number] => entry[1] > 0,
    );
    const dailyPaceHours = (avgMinsPerDay14 > 0 ? avgMinsPerDay14 : 45) / 60;

    let currentActualHrs = Math.round((baseMinutes / 60) * 10) / 10;
    const points: JpChartPoint[] = slots.map((slot, i) => {
      const idealHrs = idealHoursAtIndex(i);
      if (i <= currentIdx) {
        const minsUpToMonth = logEntries
          .filter(([day]) => day <= slot.endYmd)
          .reduce((acc, [, m]) => acc + m, 0);
        const hrs = Math.round(((baseMinutes + minsUpToMonth) / 60) * 10) / 10;
        if (i === currentIdx) currentActualHrs = hrs;
        return {
          slot,
          idealHrs,
          actualHrs: hrs,
          forecastHrs: i === currentIdx ? hrs : null,
        };
      }
      const monthsAhead = i - currentIdx;
      const projected = Math.round(currentActualHrs + monthsAhead * 30.4 * dailyPaceHours);
      return {
        slot,
        idealHrs,
        actualHrs: null,
        forecastHrs: projected,
      };
    });

    const july28Forecast =
      points[points.length - 1]?.forecastHrs ??
      points[points.length - 1]?.actualHrs ??
      Math.round(currentActualHrs);
    const maxHrs = Math.max(1050, july28Forecast + 60);

    return {
      points,
      currentIdx,
      currentActualHrs,
      july28Forecast,
      maxHrs,
      usingFallbackPace: avgMinsPerDay14 <= 0,
    };
  }, [today, jpLog, baseMinutes, avgMinsPerDay14]);

  const W = 860;
  const H = 256;
  const padL = 52;
  const padR = 22;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = model.points.length;

  const xAt = (i: number): number => padL + (i / Math.max(1, n - 1)) * plotW;
  const yHrs = (v: number): number => padT + plotH - (Math.min(v, model.maxHrs) / model.maxHrs) * plotH;

  const idealPath = model.points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yHrs(p.idealHrs).toFixed(1)}`)
    .join(' ');

  const actualPts = model.points
    .map((p, i) => (p.actualHrs !== null ? { i, v: p.actualHrs } : null))
    .filter((x): x is { i: number; v: number } => x !== null);

  const actualPath = actualPts
    .map((pt, k) => `${k === 0 ? 'M' : 'L'}${xAt(pt.i).toFixed(1)},${yHrs(pt.v).toFixed(1)}`)
    .join(' ');

  const actualArea =
    actualPts.length > 1
      ? `${actualPath} L${xAt(actualPts[actualPts.length - 1]!.i).toFixed(1)},${(
          padT + plotH
        ).toFixed(1)} L${xAt(actualPts[0]!.i).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';

  const forecastPts = model.points
    .map((p, i) => (p.forecastHrs !== null ? { i, v: p.forecastHrs } : null))
    .filter((x): x is { i: number; v: number } => x !== null);

  const forecastPath = forecastPts
    .map((pt, k) => `${k === 0 ? 'M' : 'L'}${xAt(pt.i).toFixed(1)},${yHrs(pt.v).toFixed(1)}`)
    .join(' ');

  const milestones = [
    { idx: 8, label: 'N5 · 325ч', hrs: 325 },
    { idx: 13, label: 'N4 · 600ч', hrs: 600 },
    { idx: 20, label: 'N3 · 950ч', hrs: 950 },
  ];

  const activeIdx = hoverIdx ?? model.currentIdx;
  const activePt = model.points[activeIdx]!;
  const yTicks = [0, 325, 600, 950];
  const xTickIndices = [0, 4, 8, 13, 17, 20];

  return (
    <section class="d-card d-chart-card">
      <div class="d-chart-head">
        <CardTitle
          mark="波"
          text="Кривая погружения «Факт vs План» (к 950 ч до JLPT N3)"
          extra="d-mb-0"
        />
        <div class="d-chart-badges">
          <span
            class={
              model.july28Forecast >= 950
                ? 'd-chart-badge is-pos d-num'
                : 'd-chart-badge is-acc d-num'
            }
          >
            Прогноз к 07.2028: ~{model.july28Forecast} ч
            {model.usingFallbackPace ? ' (при 45м/д)' : ' (по темпу 14д)'}
          </span>
        </div>
      </div>

      <div class="d-chart-legend">
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-acc" /> Факт часов ({model.currentActualHrs} ч)
        </span>
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-line" /> План N5 → N4 → N3
        </span>
        <span class="d-chart-legend__item">
          <i class="d-chart-dot is-forecast" /> Прогноз темпа
        </span>
        <span class="d-chart-tooltip-inline d-num">
          <strong>{activePt.slot.label}:</strong> план {activePt.idealHrs} ч ·{' '}
          {activePt.actualHrs !== null
            ? `факт ${activePt.actualHrs} ч`
            : `прогноз ~${activePt.forecastHrs ?? 0} ч`}
        </span>
      </div>

      <div class="d-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
        <svg
          class="d-chart-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Кривая часов японского языка Факт против Плана до 950 часов"
        >
          <defs>
            <linearGradient id="jpFactFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.32" />
              <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
            </linearGradient>
          </defs>

          {yTicks.map((tv) => {
            const y = yHrs(tv);
            return (
              <g key={tv}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  stroke-width="1"
                />
                <text x={padL - 8} y={y + 4} text-anchor="end" class="d-chart-axis">
                  {tv}ч
                </text>
              </g>
            );
          })}

          {/* Пунктирная эталонная траектория */}
          <path
            d={idealPath}
            fill="none"
            stroke="rgba(237, 233, 224, 0.32)"
            stroke-width="1.8"
            stroke-dasharray="5 5"
          />

          {/* Прогнозная линия от текущей точки */}
          {forecastPts.length > 1 ? (
            <path
              d={forecastPath}
              fill="none"
              stroke="var(--accent-2)"
              stroke-width="2"
              stroke-dasharray="4 4"
            />
          ) : null}

          {/* Фактическая накопленная кривая */}
          {actualArea ? <path d={actualArea} fill="url(#jpFactFill)" /> : null}
          {actualPts.length > 0 ? (
            <path
              d={actualPath}
              fill="none"
              stroke="var(--accent)"
              stroke-width="2.6"
              stroke-linecap="round"
            />
          ) : null}

          {/* Рубежи N5, N4, N3 */}
          {milestones.map((ms) => {
            const cx = xAt(ms.idx);
            const cy = yHrs(ms.hrs);
            return (
              <g key={ms.label}>
                <circle
                  cx={cx}
                  cy={cy}
                  r="4"
                  fill="var(--surface)"
                  stroke="var(--positive)"
                  stroke-width="2"
                />
                <text
                  x={ms.idx === 20 ? cx - 6 : cx}
                  y={cy - 9}
                  text-anchor={ms.idx === 20 ? 'end' : 'middle'}
                  class="d-chart-note is-pos"
                >
                  {ms.label}
                </text>
              </g>
            );
          })}

          {/* Активный маркер */}
          <line
            x1={xAt(activeIdx)}
            y1={padT}
            x2={xAt(activeIdx)}
            y2={padT + plotH}
            stroke="rgba(255,255,255,0.15)"
            stroke-width="1"
          />
          <circle
            cx={xAt(activeIdx)}
            cy={yHrs(activePt.actualHrs ?? activePt.forecastHrs ?? activePt.idealHrs)}
            r="4.5"
            fill={activePt.actualHrs !== null ? 'var(--accent)' : 'var(--accent-2)'}
            stroke="var(--bg)"
            stroke-width="2"
          />

          {xTickIndices.map((idx) => (
            <text
              key={idx}
              x={xAt(idx)}
              y={H - 9}
              text-anchor="middle"
              class="d-chart-axis"
            >
              {model.points[idx]?.slot.label}
            </text>
          ))}

          {model.points.map((pt, i) => {
            const stepW = plotW / n;
            return (
              <rect
                key={pt.slot.ym}
                x={xAt(i) - stepW / 2}
                y={padT}
                width={stepW}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'crosshair' }}
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      </div>
    </section>
  );
}
