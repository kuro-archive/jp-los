import { registerSW } from 'virtual:pwa-register';

export interface SwUpdateState {
  readonly needRefresh: boolean;
}

let needRefresh = false;
let updateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
const listeners = new Set<(state: SwUpdateState) => void>();
let started = false;

function notify(): void {
  const snapshot: SwUpdateState = { needRefresh };
  for (const fn of listeners) fn(snapshot);
}

export function initPwaUpdater(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  try {
    updateFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        needRefresh = true;
        notify();
      },
    });
  } catch {
    // В dev / тестовом окружении без SW продолжаем тихо.
  }
}

export function subscribeSwUpdate(fn: (state: SwUpdateState) => void): () => void {
  listeners.add(fn);
  fn({ needRefresh });
  return () => {
    listeners.delete(fn);
  };
}

export async function applySwUpdate(): Promise<void> {
  needRefresh = false;
  notify();
  if (updateFn !== null) {
    await updateFn(true);
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export function dismissSwUpdate(): void {
  needRefresh = false;
  notify();
}
