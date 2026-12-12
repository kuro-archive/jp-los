import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect } from 'preact/hooks';

export interface ModalPortalProps {
  readonly children: ComponentChildren;
}

/**
 * Монтирует модальные окна и мобильные шторки напрямую в корневой `.ds`
 * (сохраняя все CSS-переменные 4 тем, но выходя за пределы `.d-view-enter`),
 * чтобы `position: fixed` всегда привязывался к viewport, а `z-index` был
 * строго выше нижней мобильной панели `.folder-bottom`.
 */
export function ModalPortal({ children }: ModalPortalProps) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (typeof document === 'undefined') {
    return <>{children}</>;
  }

  const host = document.querySelector('.ds') ?? document.body;
  return createPortal(children, host);
}
