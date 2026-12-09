import type { ComponentChildren, VNode } from 'preact';

export type ProgressTone = 'accent' | 'positive' | 'warning' | 'danger' | 'auto';
export type ProgressSize = 'xs' | 'sm' | 'md';

export interface ProgressMetrics {
  readonly clampedValue: number;
  readonly safeMax: number;
  readonly ratio: number;
  readonly percent: number;
  readonly resolvedTone: Exclude<ProgressTone, 'auto'>;
}

/**
 * Чистый расчёт прогресса: защищает от деления на ноль/NaN и выбирает тон в режиме `auto`
 * (100% -> positive для целей, либо >=80% -> warning для лимитов при `mode="budget"`).
 */
export function computeProgressMetrics(
  value: number,
  max: number,
  tone: ProgressTone = 'accent',
  autoMode: 'goal' | 'budget' = 'goal',
): ProgressMetrics {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const finiteVal = Number.isFinite(value) ? value : 0;
  const clampedValue = Math.max(0, Math.min(safeMax, finiteVal));
  const rawRatio = finiteVal / safeMax;
  const ratio = Math.max(0, Math.min(1, rawRatio));
  const percent = Math.round(ratio * 100);

  let resolvedTone: Exclude<ProgressTone, 'auto'>;
  if (tone !== 'auto') {
    resolvedTone = tone;
  } else if (autoMode === 'budget') {
    resolvedTone = rawRatio >= 1 ? 'danger' : rawRatio >= 0.8 ? 'warning' : 'positive';
  } else {
    resolvedTone = ratio >= 1 ? 'positive' : 'accent';
  }

  return { clampedValue, safeMax, ratio, percent, resolvedTone };
}

export interface ProgressBarProps {
  readonly value: number;
  readonly max: number;
  readonly tone?: ProgressTone;
  /** Семантика для `tone="auto"`: `'goal'` (100% = зелёный) или `'budget'` (>=80% = жёлтый, >=100% = красный). */
  readonly autoMode?: 'goal' | 'budget';
  readonly size?: ProgressSize;
  readonly label?: ComponentChildren;
  readonly valueLabel?: ComponentChildren;
  readonly showPercent?: boolean;
  readonly ariaLabel?: string;
  readonly className?: string;
}

export function ProgressBar({
  value,
  max,
  tone = 'accent',
  autoMode = 'goal',
  size = 'sm',
  label,
  valueLabel,
  showPercent = false,
  ariaLabel,
  className,
}: ProgressBarProps): VNode {
  const m = computeProgressMetrics(value, max, tone, autoMode);
  const cls = [
    'ui-progress',
    size !== 'sm' ? `ui-progress--${size}` : '',
    m.resolvedTone !== 'accent' ? `ui-progress--${m.resolvedTone}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const rightText =
    valueLabel !== undefined ? valueLabel : showPercent ? `${m.percent}%` : undefined;
  const accessibleLabel =
    ariaLabel ?? (typeof label === 'string' ? label : `Прогресс ${m.percent}%`);

  return (
    <div class={cls}>
      {label !== undefined || rightText !== undefined ? (
        <div class="ui-progress__meta">
          {label !== undefined ? <span class="ui-progress__label">{label}</span> : <span />}
          {rightText !== undefined ? <span class="ui-progress__value">{rightText}</span> : null}
        </div>
      ) : null}
      <div
        class="ui-progress__track"
        role="progressbar"
        aria-label={accessibleLabel}
        aria-valuemin={0}
        aria-valuemax={Math.round(m.safeMax)}
        aria-valuenow={Math.round(m.clampedValue)}
      >
        <span class="ui-progress__fill" style={{ width: `${(m.ratio * 100).toFixed(1)}%` }} />
      </div>
    </div>
  );
}
