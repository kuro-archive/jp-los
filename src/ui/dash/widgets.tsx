import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { addDays, formatShort } from './dates';
import type { Ymd } from './model';

/* ---------- 1) ProgressRing: анимированное SVG-кольцо прогресса с янтарным свечением ---------- */

export interface ProgressRingProps {
  readonly value: number;
  readonly max: number;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly tone?: 'acc' | 'pos' | 'warn';
  readonly label?: string;
}

export function ProgressRing({
  value,
  max,
  size = 46,
  strokeWidth = 4,
  tone = 'acc',
  label,
}: ProgressRingProps): VNode {
  const safeMax = Math.max(1, max);
  const rawPct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));

  // Плавный старт stroke-dashoffset с 0 → rawPct при монтировании
  const [mountedPct, setMountedPct] = useState(0);
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setMountedPct(rawPct));
    return () => window.cancelAnimationFrame(raf);
  }, [rawPct]);

  const r = (size - strokeWidth * 2) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (mountedPct / 100) * circumference;

  const strokeColor =
    tone === 'pos' || rawPct >= 100
      ? 'var(--positive)'
      : tone === 'warn'
        ? 'var(--warning)'
        : 'var(--accent)';

  return (
    <div
      class={`d-pring d-pring--${tone}`}
      style={{ width: `${size}px`, height: `${size}px` }}
      role="img"
      aria-label={label ? `${label}: ${rawPct}%` : `Прогресс ${rawPct}%`}
      title={label ? `${label}: ${rawPct}%` : `${rawPct}%`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        class="d-pring__svg"
        aria-hidden="true"
      >
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="rgba(226, 232, 224, 0.1)"
          stroke-width={strokeWidth}
        />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={strokeColor}
          stroke-width={strokeWidth}
          stroke-linecap="round"
          stroke-dasharray={circumference.toFixed(2)}
          stroke-dashoffset={dashOffset.toFixed(2)}
          transform={`rotate(-90 ${cx} ${cy})`}
          class="d-pring__arc"
        />
      </svg>
      <span class="d-pring__txt d-num">{rawPct}%</span>
    </div>
  );
}

/* ---------- 2) ActivityHeatmap: мини-тепловая карта за 12 недель (84 дня, стиль GitHub) ---------- */

export interface HeatmapEntry {
  readonly value: number;
  readonly detail?: string;
}

export interface ActivityHeatmapProps {
  readonly today: Ymd;
  readonly entries: Readonly<Record<string, HeatmapEntry | number>>;
  readonly weeks?: number;
  readonly unit?: string;
  readonly thresholds?: readonly [number, number, number];
  readonly compact?: boolean;
  readonly caption?: string;
  readonly selectedDay?: Ymd;
  readonly onSelectDay?: (day: Ymd) => void;
}

// 5 уровней палитры из системных CSS-токенов (корректны и в тёмных темах, и в светлой Washi)
const HEAT_COLORS: readonly [string, string, string, string, string] = [
  'var(--heat-0)',
  'var(--heat-1)',
  'var(--heat-2)',
  'var(--heat-3)',
  'var(--heat-4)',
];

function dayOfWeekMon(ymd: Ymd): number {
  const parts = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
  // 0 = Пн ... 6 = Вс
  return (dt.getUTCDay() + 6) % 7;
}

export function ActivityHeatmap({
  today,
  entries,
  weeks = 12,
  unit = 'мин',
  thresholds = [1, 30, 60],
  compact = false,
  caption,
  selectedDay,
  onSelectDay,
}: ActivityHeatmapProps): VNode {
  // Выравниваем последнюю колонку по текущей календарной неделе (Пн–Вс)
  const todayDow = dayOfWeekMon(today);
  const currentWeekMon = addDays(today, -todayDow);
  const firstMon = addDays(currentWeekMon, -(weeks - 1) * 7);

  let activeDays = 0;
  let totalValue = 0;

  const columns: Array<
    Array<{
      readonly day: Ymd;
      readonly future: boolean;
      readonly isToday: boolean;
      readonly level: 0 | 1 | 2 | 3 | 4;
      readonly tip: string;
    }>
  > = [];

  for (let w = 0; w < weeks; w++) {
    const col: Array<{
      readonly day: Ymd;
      readonly future: boolean;
      readonly isToday: boolean;
      readonly level: 0 | 1 | 2 | 3 | 4;
      readonly tip: string;
    }> = [];

    for (let d = 0; d < 7; d++) {
      const day = addDays(firstMon, w * 7 + d);
      const future = day > today;
      const raw = entries[day];
      const val = future
        ? 0
        : typeof raw === 'number'
          ? raw
          : raw !== undefined
            ? raw.value
            : 0;
      const extra = typeof raw === 'object' && raw !== null && raw.detail ? ` · ${raw.detail}` : '';

      if (!future && val > 0) {
        activeDays++;
        totalValue += val;
      }

      const [t1, t2, t3] = thresholds;
      const level: 0 | 1 | 2 | 3 | 4 =
        val <= 0
          ? 0
          : val < t1
            ? 1
            : val < t2
              ? 2
              : val < t3
                ? 3
                : 4;

      col.push({
        day,
        future,
        isToday: day === today,
        level,
        tip: future
          ? `${formatShort(day)} · впереди`
          : val > 0
            ? `${formatShort(day)}: ${val} ${unit}${extra}`
            : `${formatShort(day)}: 0 ${unit}`,
      });
    }
    columns.push(col);
  }

  return (
    <div class={compact ? 'd-heatmap d-heatmap--compact' : 'd-heatmap'}>
      <div class="d-heatmap__head">
        <span class="d-muted-sm">
          {caption ?? `Тепловая карта за ${weeks} нед.`}
        </span>
        <span class="d-heatmap__stat d-num">
          {activeDays} акт. дн.{totalValue > 0 ? ` · ${totalValue} ${unit}` : ''}
        </span>
      </div>

      <div class="d-heatmap__body">
        <div class="d-heatmap__weekdays" aria-hidden="true">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => <span key={day}>{day}</span>)}
        </div>
        <div
          class="d-heatmap__grid"
          style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
          role={onSelectDay ? 'group' : 'img'}
          aria-label={`Активность за ${weeks} недель: ${activeDays} активных дней`}
        >
          {columns.map((col, wIdx) => (
            <div key={wIdx} class="d-heatmap__col" role={onSelectDay ? 'row' : undefined}>
              {col.map((cell) => {
                const classes = [
                  'd-heatmap__cell',
                  cell.future ? 'is-future' : '',
                  cell.isToday ? 'is-today' : '',
                  selectedDay === cell.day ? 'is-selected' : '',
                ].filter(Boolean).join(' ');
                const cellStyle = cell.future ? undefined : { backgroundColor: HEAT_COLORS[cell.level] };
                return onSelectDay ? (
                  <button
                    key={cell.day}
                    type="button"
                    class={classes}
                    style={cellStyle}
                    title={cell.tip}
                    aria-label={`${cell.day}: ${cell.tip}`}
                    aria-pressed={selectedDay === cell.day}
                    disabled={cell.future}
                    onClick={() => onSelectDay(cell.day)}
                  >
                    <span>{Number(cell.day.slice(-2))}</span>
                  </button>
                ) : (
                  <span key={cell.day} class={classes} style={cellStyle} title={cell.tip} />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div class="d-heatmap__legend d-num" aria-hidden="true">
        <span>меньше</span>
        <span class="d-heatmap__swatches">
          {HEAT_COLORS.map((c, idx) => (
            <i key={idx} style={{ backgroundColor: c }} />
          ))}
        </span>
        <span>больше</span>
      </div>
    </div>
  );
}

/* ---------- 3) CategorySplitBar: сегментированная цветная полоса с легендой ---------- */

export interface SplitSegment {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly valueLabel?: string;
  readonly color: string;
}

export interface CategorySplitBarProps {
  readonly segments: readonly SplitSegment[];
  readonly emptyText?: string;
}

export function CategorySplitBar({
  segments,
  emptyText = 'Пока нет данных для разбивки',
}: CategorySplitBarProps): VNode {
  const total = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0);

  if (total <= 0) {
    return (
      <div class="d-split">
        <div class="d-split__track is-empty" aria-hidden="true" />
        <p class="d-muted-sm d-mt-6">{emptyText}</p>
      </div>
    );
  }

  const active = segments.filter((s) => s.value > 0);

  return (
    <div class="d-split">
      <div class="d-split__track" role="img" aria-label="Разбивка по категориям">
        {active.map((seg) => {
          const pct = Math.max(2, Math.round((seg.value / total) * 1000) / 10);
          return (
            <span
              key={seg.id}
              class="d-split__seg"
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              title={`${seg.label}: ${seg.valueLabel ?? seg.value} (${Math.round((seg.value / total) * 100)}%)`}
            />
          );
        })}
      </div>

      <div class="d-split__legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <span
              key={seg.id}
              class={seg.value > 0 ? 'd-split__item' : 'd-split__item is-zero'}
            >
              <i class="d-split__dot" style={{ backgroundColor: seg.color }} aria-hidden="true" />
              <span class="d-split__name">{seg.label}</span>
              <span class="d-split__val d-num">
                {seg.valueLabel ?? seg.value}
                {seg.value > 0 ? ` (${pct}%)` : ''}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Утилита форматирования неразрывных сумм (≥32 900 ₽, 1 000 ₽, ¥7 500) ---------- */

const NBSP = '\u00A0';

/**
 * Заменяет обычные пробелы внутри сумм с валютой (`₽`, `¥`, `MNT`) на неразрывные `\u00A0`,
 * чтобы знак `₽` и разряды вроде `≥32 900 ₽` никогда не отрывались на новую строку.
 */
export function formatNbspMoney(text: string): string {
  return text
    .replace(/(\d)\s+(?=\d{3}(?:\s*(?:₽|к\s*₽|тыс|MNT)\b|\D))/g, `$1${NBSP}`)
    .replace(/(\d|к)\s+(₽|MNT)/g, `$1${NBSP}$2`)
    .replace(/(¥\s*\d+)\s+(\d{3})/g, `$1${NBSP}$2`);
}
