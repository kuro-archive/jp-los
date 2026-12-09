import type { ComponentChildren, VNode } from 'preact';

export type ToastTone = 'neutral' | 'positive' | 'warning' | 'danger';

export interface ToastProps {
  readonly message: ComponentChildren;
  readonly tone?: ToastTone;
  readonly role?: 'status' | 'alert';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly onDismiss?: () => void;
  readonly dismissLabel?: string;
  readonly className?: string;
}

export function Toast({
  message,
  tone = 'neutral',
  role,
  actionLabel,
  onAction,
  onDismiss,
  dismissLabel = 'Скрыть уведомление',
  className,
}: ToastProps): VNode {
  const effectiveRole = role ?? (tone === 'danger' ? 'alert' : 'status');
  const cls = [
    'ui-toast',
    tone !== 'neutral' ? `ui-toast--${tone}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      class={cls}
      role={effectiveRole}
      aria-live={effectiveRole === 'alert' ? 'assertive' : 'polite'}
    >
      <span class="ui-toast__dot" aria-hidden="true" />
      <span class="ui-toast__msg">{message}</span>
      {actionLabel !== undefined && onAction !== undefined ? (
        <button type="button" class="ui-toast__action" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
      {onDismiss !== undefined ? (
        <button
          type="button"
          class="ui-toast__close"
          aria-label={dismissLabel}
          onClick={onDismiss}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export interface ToastViewportProps {
  readonly children: ComponentChildren;
  readonly className?: string;
}

export function ToastViewport({ children, className }: ToastViewportProps): VNode {
  const cls = className ? `ui-toast-viewport ${className}` : 'ui-toast-viewport';
  return (
    <div class={cls} aria-label="Системные уведомления">
      {children}
    </div>
  );
}
