import type { ComponentChildren, JSX, Ref, VNode } from 'preact';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'subtle'
  | 'positive'
  | 'danger'
  | 'ghost';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<JSX.HTMLAttributes<HTMLButtonElement>, 'size' | 'loading'> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly type?: 'button' | 'submit' | 'reset';
  readonly fullWidth?: boolean;
  readonly loading?: boolean;
  readonly disabled?: boolean;
  readonly leftIcon?: ComponentChildren;
  readonly rightIcon?: ComponentChildren;
  /** Подсказка горячей клавиши (автоматически скрывается на тач-экранах). */
  readonly kbd?: string;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly className?: string;
  readonly children?: ComponentChildren;
}

export function buildButtonClassName(opts: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  iconOnly?: boolean;
  className?: string;
}): string {
  const variant = opts.variant ?? 'secondary';
  const size = opts.size ?? 'md';
  return [
    'ui-btn',
    variant !== 'secondary' ? `ui-btn--${variant}` : '',
    size !== 'md' ? `ui-btn--${size}` : '',
    opts.fullWidth ? 'ui-btn--full' : '',
    opts.iconOnly ? 'ui-icon-btn' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  fullWidth = false,
  loading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  kbd,
  buttonRef,
  className,
  children,
  ...rest
}: ButtonProps): VNode {
  const cls = buildButtonClassName({ variant, size, fullWidth, className });
  const isDisabled = disabled || loading;

  return (
    <button
      {...rest}
      ref={buttonRef}
      type={type}
      class={cls}
      disabled={isDisabled}
      aria-busy={loading ? true : undefined}
    >
      {loading ? (
        <span class="ui-btn__spinner" aria-hidden="true" />
      ) : leftIcon !== undefined ? (
        <span class="ui-btn__icon" aria-hidden="true">
          {leftIcon}
        </span>
      ) : null}
      {children !== undefined ? <span>{children}</span> : null}
      {rightIcon !== undefined && !loading ? (
        <span class="ui-btn__icon" aria-hidden="true">
          {rightIcon}
        </span>
      ) : null}
      {kbd !== undefined ? <kbd class="ui-btn__kbd">{kbd}</kbd> : null}
    </button>
  );
}

export interface IconButtonProps
  extends Omit<JSX.HTMLAttributes<HTMLButtonElement>, 'size' | 'loading'> {
  readonly label: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly disabled?: boolean;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly className?: string;
  readonly children: ComponentChildren;
}

export function IconButton({
  label,
  variant = 'ghost',
  size = 'md',
  disabled = false,
  buttonRef,
  className,
  children,
  ...rest
}: IconButtonProps): VNode {
  const cls = buildButtonClassName({ variant, size, iconOnly: true, className });
  return (
    <button
      {...rest}
      ref={buttonRef}
      type="button"
      class={cls}
      disabled={disabled}
      aria-label={label}
      title={rest.title ?? label}
    >
      <span class="ui-btn__icon" aria-hidden="true">
        {children}
      </span>
    </button>
  );
}
