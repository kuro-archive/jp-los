import { useEffect, useState } from 'preact/hooks';
import { onLocalWrite } from '../store/live';
import { loadConfig } from './gist';
import { syncNow, type SyncResult } from './sync';

/* Автосинк: при старте, через 20 с после последней правки, при возвращении сети
 * и при сворачивании вкладки (если есть неотправленные правки). */

export type SyncPhase = 'off' | 'idle' | 'pending' | 'syncing' | 'error';

export interface SyncStatus {
  readonly phase: SyncPhase;
  /** Время последнего успешного синка, мс. */
  readonly lastAt: number | null;
  readonly message: string;
}

const DEBOUNCE_MS = 20_000;
const LAST_KEY = 'jp-los.sync.last';

let status: SyncStatus = {
  phase: loadConfig() ? 'idle' : 'off',
  lastAt: readLast(),
  message: '',
};
const listeners = new Set<() => void>();
let timer: number | undefined;
let running: Promise<SyncResult | null> | null = null;
let again = false;
let started = false;

function readLast(): number | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function setStatus(next: Partial<SyncStatus>): void {
  status = { ...status, ...next };
  for (const fn of listeners) fn();
}

export function getSyncStatus(): SyncStatus {
  return status;
}

/** Подключение или отключение gist поменяло конфиг: обновить фазу. */
export function refreshSyncConfig(): void {
  setStatus({ phase: loadConfig() ? 'idle' : 'off', message: '' });
}

/** Синхронизировать сейчас. null — синк не настроен. */
export function runSync(): Promise<SyncResult | null> {
  window.clearTimeout(timer);
  if (running) {
    again = true;
    return running;
  }
  const cfg = loadConfig();
  if (!cfg) {
    setStatus({ phase: 'off' });
    return Promise.resolve(null);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (status.phase !== 'pending') setStatus({ phase: 'pending', message: '' });
    return Promise.resolve(null);
  }
  setStatus({ phase: 'syncing', message: '' });
  running = syncNow(cfg)
    .then((result) => {
      const lastAt = Date.now();
      try {
        localStorage.setItem(LAST_KEY, String(lastAt));
      } catch {
        // приватный режим: время синка просто не запомнится
      }
      setStatus({ phase: 'idle', lastAt, message: '' });
      return result;
    })
    .catch((error: unknown) => {
      setStatus({ phase: 'error', message: error instanceof Error ? error.message : String(error) });
      throw error;
    })
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        schedule(2_000);
      }
    });
  return running;
}

function schedule(delay: number): void {
  if (!loadConfig()) return;
  window.clearTimeout(timer);
  if (status.phase !== 'syncing') setStatus({ phase: 'pending' });
  timer = window.setTimeout(() => {
    runSync().catch(() => undefined);
  }, delay);
}

/** Запускается один раз из корня приложения после загрузки базы. */
export function startAutoSync(): void {
  if (started) return;
  started = true;
  onLocalWrite(() => schedule(DEBOUNCE_MS));
  window.addEventListener('online', () => schedule(1_000));
  window.addEventListener('pagehide', () => {
    if (status.phase === 'pending') runSync().catch(() => undefined);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && status.phase === 'pending') {
      runSync().catch(() => undefined);
    }
    if (document.visibilityState === 'visible') schedule(1_500);
  });
  if (loadConfig() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    runSync().catch(() => undefined);
  }
}

export function useSyncStatus(): SyncStatus {
  const [s, setS] = useState(status);
  useEffect(() => {
    setS(status);
    const fn = (): void => setS(status);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return s;
}

/** «2 мин назад» для строки статуса. */
export function syncAgo(lastAt: number | null, nowMs: number): string {
  if (lastAt === null) return 'ещё не было';
  const min = Math.floor((nowMs - lastAt) / 60_000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ч назад`;
  return `${Math.floor(h / 24)} дн. назад`;
}
