import type { ComponentType, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/**
 * Кэширующая обёртка динамического `import()` без внешних зависимостей:
 * после первой подгрузки чанка компонент рендерится синхронно без мигания,
 * а при обрыве сети показывает кнопку повтора вместо пустого экрана.
 */
export function createLazy<P extends object>(
  loader: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  let cached: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;

  return function LazyWrapper(props: P): VNode | null {
    const [Comp, setComp] = useState<ComponentType<P> | null>(() => cached);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
      if (cached !== null) {
        if (Comp === null) setComp(() => cached);
        return undefined;
      }
      let alive = true;
      setFailed(false);
      if (pending === null) {
        pending = loader().then((loaded) => {
          cached = loaded;
          return loaded;
        });
      }
      void pending
        .then((loaded) => {
          if (alive) setComp(() => loaded);
        })
        .catch((err: unknown) => {
          pending = null;
          console.error('jp-los: не удалось загрузить чанк экрана', err);
          if (alive) setFailed(true);
        });
      return () => {
        alive = false;
      };
    }, [Comp, attempt]);

    if (failed) {
      return (
        <div class="ds-wrap d-screen">
          <div class="d-card d-empty-state">
            <p class="d-empty">Не удалось загрузить раздел (проверьте сеть или обновите страницу).</p>
            <button
              type="button"
              class="d-btn d-btn--sm d-mt-10"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Повторить загрузку
            </button>
          </div>
        </div>
      );
    }

    if (Comp === null) return null;
    return <Comp {...props} />;
  };
}
