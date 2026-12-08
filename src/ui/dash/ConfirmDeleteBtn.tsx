import { useEffect, useState } from 'preact/hooks';

export interface ConfirmDeleteBtnProps {
  readonly label?: string;
  readonly confirmLabel?: string;
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly iconOnly?: boolean;
  readonly onConfirm: () => void;
}

/**
 * Тактильное инлайн-подтверждение удаления в 2 клика без браузерного window.confirm().
 * Первый клик раскрывает компактную плашку «Точно? [Удалить] [×]», второй — подтверждает.
 */
export function ConfirmDeleteBtn({
  label = 'Удалить',
  confirmLabel = 'Точно?',
  ariaLabel,
  title,
  iconOnly = false,
  onConfirm,
}: ConfirmDeleteBtnProps) {
  const [armed, setArmed] = useState(false);

  // Плашка подтверждения сама сворачивается через 4 с и по Esc — не висит «взведённой».
  useEffect(() => {
    if (!armed) return undefined;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') setArmed(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onKey); };
  }, [armed]);

  if (armed) {
    return (
      <span class="d-confirm-pill" role="group" aria-label={confirmLabel}>
        <button
          type="button"
          class="d-confirm-pill__yes"
          onClick={() => {
            setArmed(false);
            onConfirm();
          }}
        >
          {iconOnly ? 'Удалить' : `${confirmLabel} Да`}
        </button>
        <button
          type="button"
          class="d-confirm-pill__no"
          aria-label="Отмена"
          onClick={() => setArmed(false)}
        >
          ×
        </button>
      </span>
    );
  }

  if (iconOnly) {
    return (
      <button
        type="button"
        class="d-icon-btn"
        aria-label={ariaLabel ?? label}
        title={title ?? ariaLabel ?? label}
        onClick={() => setArmed(true)}
      >
        ×
      </button>
    );
  }

  return (
    <button
      type="button"
      class="d-btn d-btn--sm d-btn--ghost-danger"
      aria-label={ariaLabel}
      title={title}
      onClick={() => setArmed(true)}
    >
      {label}
    </button>
  );
}
