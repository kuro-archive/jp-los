import type { ComponentChildren, JSX, VNode } from 'preact';

export type CardSurface = 1 | 2 | 'ghost';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';
export type CardTone = 'default' | 'accent' | 'positive' | 'warning' | 'danger';

export interface CardHeaderProps {
  /** Опциональная японская кандзи-печать (например «金», «語», «技»). */
  readonly mark?: string;
  readonly title: ComponentChildren;
  readonly subtitle?: ComponentChildren;
  /** Правая сводка / метрика с tabular-nums. */
  readonly aside?: ComponentChildren;
  readonly className?: string;
}

export function CardHeader({
  mark,
  title,
  subtitle,
  aside,
  className,
}: CardHeaderProps): VNode {
  const cls = className ? `ui-card__header ${className}` : 'ui-card__header';
  return (
    <div class={cls}>
      <div class="ui-card__heading">
        {mark !== undefined ? (
          <span class="ui-card__mark" lang="ja" aria-hidden="true">
            {mark}
          </span>
        ) : null}
        <div class="ui-card__titles">
          <h2 class="ui-card__title">{title}</h2>
          {subtitle !== undefined ? <p class="ui-card__subtitle">{subtitle}</p> : null}
        </div>
      </div>
      {aside !== undefined ? <div class="ui-card__aside">{aside}</div> : null}
    </div>
  );
}

export interface CardProps {
  readonly as?: 'section' | 'div' | 'article';
  readonly surface?: CardSurface;
  readonly padding?: CardPadding;
  readonly tone?: CardTone;
  readonly interactive?: boolean;
  readonly mark?: string;
  readonly title?: ComponentChildren;
  readonly subtitle?: ComponentChildren;
  readonly aside?: ComponentChildren;
  readonly id?: string;
  readonly className?: string;
  readonly ariaLabel?: string;
  readonly onClick?: JSX.MouseEventHandler<HTMLElement>;
  readonly children?: ComponentChildren;
}

export function buildCardClassName(opts: {
  surface?: CardSurface;
  padding?: CardPadding;
  tone?: CardTone;
  interactive?: boolean;
  className?: string;
}): string {
  const surface = opts.surface ?? 1;
  const padding = opts.padding ?? 'md';
  const tone = opts.tone ?? 'default';
  return [
    'ui-card',
    surface === 2 ? 'ui-card--surface-2' : surface === 'ghost' ? 'ui-card--ghost' : '',
    `ui-card--pad-${padding}`,
    tone !== 'default' ? `ui-card--tone-${tone}` : '',
    opts.interactive ? 'ui-card--interactive' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function Card({
  as: Tag = 'section',
  surface = 1,
  padding = 'md',
  tone = 'default',
  interactive = false,
  mark,
  title,
  subtitle,
  aside,
  id,
  className,
  ariaLabel,
  onClick,
  children,
}: CardProps): VNode {
  const cls = buildCardClassName({ surface, padding, tone, interactive, className });
  const handleKeyDown: JSX.KeyboardEventHandler<HTMLElement> | undefined =
    interactive && onClick
      ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.currentTarget.click();
          }
        }
      : undefined;

  return (
    <Tag
      id={id}
      class={cls}
      aria-label={ariaLabel}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? 'button' : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
    >
      {title !== undefined ? (
        <CardHeader mark={mark} title={title} subtitle={subtitle} aside={aside} />
      ) : null}
      {children}
    </Tag>
  );
}
