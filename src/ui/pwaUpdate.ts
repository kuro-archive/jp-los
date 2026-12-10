import { registerSW } from 'virtual:pwa-register';

export interface SwUpdateState {
  readonly needRefresh: boolean;
}

const UPDATE_THROTTLE_MS = 5 * 60_000;

let needRefresh = false;
let updateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheckAt = 0;
const listeners = new Set<(state: SwUpdateState) => void>();
let started = false;

function notify(): void {
  const snapshot: SwUpdateState = { needRefresh };
  for (const fn of listeners) fn(snapshot);
}

function checkForSwUpdate(): void {
  if (swRegistration === null) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if (now - lastUpdateCheckAt < UPDATE_THROTTLE_MS) return;
  lastUpdateCheckAt = now;
  void swRegistration.update().catch(() => undefined);
}

export function initPwaUpdater(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  try {
    updateFn = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        swRegistration = registration ?? null;
        lastUpdateCheckAt = Date.now();
      },
      onNeedRefresh() {
        needRefresh = true;
        notify();
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForSwUpdate();
    });
    window.addEventListener('focus', checkForSwUpdate);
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
