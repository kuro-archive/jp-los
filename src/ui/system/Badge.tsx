import type { ComponentChildren, VNode } from 'preact';

export type BadgeTone = 'neutral' | 'accent' | 'positive' | 'warning' | 'danger' | 'info';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  readonly tone?: BadgeTone;
  readonly size?: BadgeSize;
  /** Индикатор-точка статуса (например для Gist-синка: synced / syncing / error). */
  readonly dot?: boolean;
  /** Моноширинный шрифт с tabular-nums для числовых бейджей и курсов валют. */
  readonly mono?: boolean;
  readonly title?: string;
  readonly className?: string;
  readonly children: ComponentChildren;
}

export function buildBadgeClassName(opts: {
  tone?: BadgeTone;
  size?: BadgeSize;
  mono?: boolean;
  className?: string;
}): string {
  const tone = opts.tone ?? 'neutral';
  const size = opts.size ?? 'sm';
  return [
    'ui-badge',
    tone !== 'neutral' ? `ui-badge--${tone}` : '',
    size === 'md' ? 'ui-badge--md' : '',
    opts.mono ? 'ui-badge--mono' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function Badge({
  tone = 'neutral',
  size = 'sm',
  dot = false,
  mono = false,
  title,
  className,
  children,
}: BadgeProps): VNode {
  const cls = buildBadgeClassName({ tone, size, mono, className });
  return (
    <span class={cls} title={title}>
      {dot ? <i class="ui-badge__dot" aria-hidden="true" /> : null}
      <span>{children}</span>
    </span>
  );
}
