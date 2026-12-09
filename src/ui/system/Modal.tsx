import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { IconButton } from './Button';

export type ModalSize = 'sm' | 'md' | 'lg';
export type ModalVariant = 'dialog' | 'sheet';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Счётчик открытых модалок, чтобы вложенные/быстрые переключения не ломали overflow на body. */
let activeScrollLocks = 0;
let savedBodyOverflow = '';

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  if (activeScrollLocks === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeScrollLocks++;
  let released = false;
  return () => {
    if (released || typeof document === 'undefined') return;
    released = true;
    activeScrollLocks = Math.max(0, activeScrollLocks - 1);
    if (activeScrollLocks === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export interface ModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: ComponentChildren;
  readonly subtitle?: ComponentChildren;
  readonly ariaLabel?: string;
  readonly size?: ModalSize;
  /** `'dialog'` (центрирован на ПК, bottom-sheet на мобилке) или `'sheet'` (всегда bottom-sheet). */
  readonly variant?: ModalVariant;
  readonly closeOnBackdrop?: boolean;
  readonly initialFocusRef?: { readonly current: HTMLElement | null };
  readonly footer?: ComponentChildren;
  readonly className?: string;
  readonly children: ComponentChildren;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  ariaLabel,
  size = 'md',
  variant = 'dialog',
  closeOnBackdrop = true,
  initialFocusRef,
  footer,
  className,
  children,
}: ModalProps): VNode | null {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const releaseLock = acquireBodyScrollLock();
    const previousActive =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusTarget = initialFocusRef?.current ?? getFocusableElements(panelRef.current)[0] ?? panelRef.current;
    focusTarget?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = getFocusableElements(panelRef.current);
      if (focusable.length === 0) {
        e.preventDefault();
        panelRef.current?.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      const inside = panelRef.current?.contains(active) ?? false;

      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releaseLock();
      previousActive?.focus({ preventScroll: true });
    };
  }, [open, initialFocusRef]);

  if (!open) return null;

  const backdropCls =
    variant === 'sheet'
      ? 'ui-modal-backdrop ui-modal-backdrop--sheet'
      : 'ui-modal-backdrop';

  const modalCls = [
    'ui-modal',
    size !== 'md' ? `ui-modal--${size}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      class={backdropCls}
      onClick={closeOnBackdrop ? () => onCloseRef.current() : undefined}
    >
      <div
        ref={panelRef}
        class={modalCls}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? titleId : undefined}
        aria-label={title === undefined ? (ariaLabel ?? 'Диалоговое окно') : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="ui-modal__grip" aria-hidden="true" />
        {title !== undefined ? (
          <div class="ui-modal__header">
            <div>
              <h2 id={titleId} class="ui-modal__title">
                {title}
              </h2>
              {subtitle !== undefined ? <p class="ui-modal__subtitle">{subtitle}</p> : null}
            </div>
            <IconButton label="Закрыть" size="sm" onClick={() => onCloseRef.current()}>
              ×
            </IconButton>
          </div>
        ) : null}
        <div class="ui-modal__body">{children}</div>
        {footer !== undefined ? <div class="ui-modal__footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export type BottomSheetProps = Omit<ModalProps, 'variant'>;

export function BottomSheet(props: BottomSheetProps): VNode | null {
  return <Modal {...props} variant="sheet" />;
}
