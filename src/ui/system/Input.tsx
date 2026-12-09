import type { ComponentChildren, JSX, Ref, VNode } from 'preact';
import { useId } from 'preact/hooks';

export type InputSize = 'sm' | 'md' | 'lg';

export interface FieldProps {
  readonly label?: ComponentChildren;
  /** Динамическая подсказка справа от лейбла (например live-пересчёт курса или ₽/ч). */
  readonly liveHint?: ComponentChildren;
  readonly hint?: ComponentChildren;
  readonly error?: string | null;
  readonly htmlFor?: string;
  readonly className?: string;
  readonly children: ComponentChildren;
}

export function Field({
  label,
  liveHint,
  hint,
  error,
  htmlFor,
  className,
  children,
}: FieldProps): VNode {
  const cls = className ? `ui-field ${className}` : 'ui-field';
  const hasError = typeof error === 'string' && error.length > 0;
  return (
    <div class={cls}>
      {label !== undefined || liveHint !== undefined ? (
        <div class="ui-field__head">
          {label !== undefined ? (
            htmlFor !== undefined ? (
              <label class="ui-field__label" for={htmlFor}>
                {label}
              </label>
            ) : (
              <span class="ui-field__label">{label}</span>
            )
          ) : null}
          {liveHint !== undefined ? <span class="ui-field__live">{liveHint}</span> : null}
        </div>
      ) : null}
      {children}
      {hasError ? (
        <p class="ui-field__error" role="alert">
          {error}
        </p>
      ) : hint !== undefined ? (
        <p class="ui-field__hint">{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps
  extends Omit<JSX.InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix' | 'id'> {
  readonly id?: string;
  readonly size?: InputSize;
  /** Включает моноширинный шрифт с tabular-nums (для сумм, курсов, часов и дат). */
  readonly numeric?: boolean;
  readonly invalid?: boolean;
  readonly prefix?: ComponentChildren;
  readonly suffix?: ComponentChildren;
  readonly label?: ComponentChildren;
  readonly liveHint?: ComponentChildren;
  readonly hint?: ComponentChildren;
  readonly error?: string | null;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly wrapperClassName?: string;
  readonly className?: string;
}

export function Input({
  size = 'md',
  numeric = false,
  invalid = false,
  prefix,
  suffix,
  label,
  liveHint,
  hint,
  error,
  id,
  disabled,
  inputRef,
  wrapperClassName,
  className,
  ...rest
}: InputProps): VNode {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hasError = invalid || (typeof error === 'string' && error.length > 0);

  const wrapCls = [
    'ui-input-wrap',
    size !== 'md' ? `ui-input-wrap--${size}` : '',
    hasError ? 'is-invalid' : '',
    disabled ? 'is-disabled' : '',
    wrapperClassName ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const inpCls = ['ui-input', numeric ? 'ui-input--numeric' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  const control = (
    <div class={wrapCls}>
      {prefix !== undefined ? (
        <span class="ui-input__affix ui-input__affix--prefix">{prefix}</span>
      ) : null}
      <input
        {...rest}
        ref={inputRef}
        id={inputId}
        disabled={disabled}
        aria-invalid={hasError ? true : undefined}
        class={inpCls}
      />
      {suffix !== undefined ? (
        <span class="ui-input__affix ui-input__affix--suffix">{suffix}</span>
      ) : null}
    </div>
  );

  if (
    label !== undefined ||
    liveHint !== undefined ||
    hint !== undefined ||
    (typeof error === 'string' && error.length > 0)
  ) {
    return (
      <Field label={label} liveHint={liveHint} hint={hint} error={error} htmlFor={inputId}>
        {control}
      </Field>
    );
  }

  return control;
}

export interface TextareaProps
  extends Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  readonly id?: string;
  readonly invalid?: boolean;
  readonly label?: ComponentChildren;
  readonly liveHint?: ComponentChildren;
  readonly hint?: ComponentChildren;
  readonly error?: string | null;
  readonly textareaRef?: Ref<HTMLTextAreaElement>;
  readonly className?: string;
}

export function Textarea({
  invalid = false,
  label,
  liveHint,
  hint,
  error,
  id,
  textareaRef,
  className,
  ...rest
}: TextareaProps): VNode {
  const autoId = useId();
  const areaId = id ?? autoId;
  const hasError = invalid || (typeof error === 'string' && error.length > 0);
  const cls = ['ui-textarea', hasError ? 'is-invalid' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  const control = (
    <textarea
      {...rest}
      ref={textareaRef}
      id={areaId}
      aria-invalid={hasError ? true : undefined}
      class={cls}
    />
  );

  if (
    label !== undefined ||
    liveHint !== undefined ||
    hint !== undefined ||
    (typeof error === 'string' && error.length > 0)
  ) {
    return (
      <Field label={label} liveHint={liveHint} hint={hint} error={error} htmlFor={areaId}>
        {control}
      </Field>
    );
  }

  return control;
}
