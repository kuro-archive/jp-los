import { useEffect, useState } from 'preact/hooks';
import { nowIso } from '../domain/time';
import type { AppState, DocRecord, Meta } from '../domain/types';
import { commitChange, loadState, requestPersistence, saveFullState } from './db';
import { seedState } from './seed';

/* Единственный источник состояния в памяти.
 * Все чтения и записи IndexedDB идут через serial(): перечитывание базы
 * никогда не обгонит незавершённую запись, а синк не затрёт свежую правку. */

type Listener = () => void;

export interface PersistenceStatus {
  readonly ok: boolean;
  readonly error: string | null;
  readonly failedAt: number | null;
}

const HEALTHY_PERSISTENCE: PersistenceStatus = {
  ok: true,
  error: null,
  failedAt: null,
};

let current: AppState | null = null;
let persistenceStatus: PersistenceStatus = HEALTHY_PERSISTENCE;
const listeners = new Set<Listener>();
const writeHooks = new Set<Listener>();
const persistenceListeners = new Set<Listener>();
let queue: Promise<unknown> = Promise.resolve();

const DEVICE_KEY = 'jp-los.device';

/** Стабильный идентификатор этого браузера: пишется в поле `by` каждой правки. */
export function deviceId(): string {
  try {
    const known = localStorage.getItem(DEVICE_KEY);
    if (known) return known;
    const made = `dev_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    return 'dev_local';
  }
}

export function getState(): AppState | null {
  return current;
}

export function getPersistenceStatus(): PersistenceStatus {
  return persistenceStatus;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function subscribePersistence(fn: Listener): () => void {
  persistenceListeners.add(fn);
  return () => persistenceListeners.delete(fn);
}

/** Вызывается после каждой локальной записи. Сюда подписан автосинк. */
export function onLocalWrite(fn: Listener): () => void {
  writeHooks.add(fn);
  return () => writeHooks.delete(fn);
}

function emit(): void {
  for (const fn of listeners) fn();
}

function emitPersistence(): void {
  for (const fn of persistenceListeners) fn();
}

function wrote(): void {
  for (const fn of writeHooks) fn();
}

function setPersistence(next: PersistenceStatus): void {
  persistenceStatus = next;
  emitPersistence();
}

export function clearPersistenceError(): void {
  if (!persistenceStatus.ok) {
    setPersistence(HEALTHY_PERSISTENCE);
  }
}

function formatPersistenceError(context: string, error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return `${context}: недостаточно места в хранилище браузера (QuotaExceededError). Освободите место или скачайте бэкап.`;
  }
  if (error instanceof Error && error.message) {
    return `${context}: ${error.message}`;
  }
  return `${context}: ${String(error)}`;
}

export function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

function setCurrent(next: AppState): void {
  current = next;
  emit();
}

/** Внутренний сброс состояния (для изолированных unit-тестов). */
export function _setStateForTest(next: AppState | null): void {
  current = next;
  persistenceStatus = HEALTHY_PERSISTENCE;
  emit();
  emitPersistence();
}

/** Для синка: обновить память после применения слияния, не считая это локальной правкой. */
export function setAfterSync(next: AppState): void {
  setCurrent(next);
}

/** Перечитать базу в память. */
export function reload(): Promise<void> {
  return serial(async () => {
    const s = await loadState();
    if (s) setCurrent(s);
  });
}

export type Migration = (state: AppState) => Promise<DocRecord[]>;

/**
 * Открывает базу. При первом запуске пишет стартовое состояние денег.
 * Затем прогоняет миграции и сиды docs: они возвращают только недостающие записи.
 */
export function boot(migrations: readonly Migration[]): Promise<AppState> {
  return serial(async () => {
    void requestPersistence().catch((error: unknown) => {
      console.warn('jp-los: постоянное хранилище не выдано браузером', error);
    });
    let s = await loadState();
    if (!s) {
      s = seedState();
      await saveFullState(s);
    }
    for (const migrate of migrations) {
      const add = await migrate(s);
      if (add.length === 0) continue;
      await commitChange({ docs: add });
      const docs: Record<string, DocRecord> = { ...s.docs };
      for (const d of add) docs[d.id] = d;
      s = { ...s, docs };
    }
    setPersistence(HEALTHY_PERSISTENCE);
    setCurrent(s);
    return s;
  });
}

/**
 * Записать документы. Память обновляется оптимистически, запись в IndexedDB идёт через очередь.
 * При ошибке записи (quota/abort/I/O) оптимистическая правка откатывается к состоянию в базе,
 * а статус ошибки сохраняется и отображается пользователю.
 */
export function putDocs(records: readonly DocRecord[]): Promise<void> {
  if (current === null || records.length === 0) return Promise.resolve();
  const prevDocs = new Map<string, DocRecord | undefined>();
  const docs = { ...current.docs };
  for (const r of records) {
    prevDocs.set(r.id, current.docs[r.id]);
    docs[r.id] = r;
  }
  setCurrent({ ...current, docs });

  const job = serial(async () => {
    try {
      await commitChange({ docs: [...records] });
      clearPersistenceError();
    } catch (error: unknown) {
      const message = formatPersistenceError('Документы не сохранены', error);
      console.error('jp-los: документы не сохранены', error);
      setPersistence({ ok: false, error: message, failedAt: Date.now() });
      try {
        const persisted = await loadState();
        if (persisted) {
          setCurrent(persisted);
        } else if (current !== null) {
          const rolled = { ...current.docs };
          for (const r of records) {
            if (rolled[r.id] === r) {
              const prev = prevDocs.get(r.id);
              if (prev === undefined) delete rolled[r.id];
              else rolled[r.id] = prev;
            }
          }
          setCurrent({ ...current, docs: rolled });
        }
      } catch {
        if (current !== null) {
          const rolled = { ...current.docs };
          for (const r of records) {
            if (rolled[r.id] === r) {
              const prev = prevDocs.get(r.id);
              if (prev === undefined) delete rolled[r.id];
              else rolled[r.id] = prev;
            }
          }
          setCurrent({ ...current, docs: rolled });
        }
      }
      throw error;
    }
  });

  job.then(wrote).catch(() => undefined);
  return job;
}

/** Правка скалярных полей Meta (лимит месяца, курсы) с откатом при ошибке IndexedDB. */
export function patchMeta(
  patch: Partial<Omit<Meta, 'u' | 'createdAt' | 'baseCur'>>,
): Promise<void> {
  if (current === null) return Promise.resolve();
  const prevMeta = current.meta;
  const meta: Meta = { ...prevMeta, ...patch, u: nowIso() };
  setCurrent({ ...current, meta });

  const job = serial(async () => {
    try {
      await commitChange({ meta });
      clearPersistenceError();
    } catch (error: unknown) {
      const message = formatPersistenceError('Настройки не сохранены', error);
      console.error('jp-los: настройки не сохранены', error);
      setPersistence({ ok: false, error: message, failedAt: Date.now() });
      try {
        const persisted = await loadState();
        if (persisted) setCurrent(persisted);
        else if (current !== null && current.meta === meta) setCurrent({ ...current, meta: prevMeta });
      } catch {
        if (current !== null && current.meta === meta) setCurrent({ ...current, meta: prevMeta });
      }
      throw error;
    }
  });

  job.then(wrote).catch(() => undefined);
  return job;
}

/**
 * Запись через доменные действия (деньги): job получает актуальное состояние
 * в момент исполнения, после записи база перечитывается.
 */
export async function write(job: (state: AppState) => Promise<void>): Promise<void> {
  await serial(async () => {
    const s = current ?? (await loadState());
    if (!s) throw new Error('База ещё не открыта');
    try {
      await job(s);
      const fresh = await loadState();
      if (fresh) setCurrent(fresh);
      clearPersistenceError();
    } catch (error: unknown) {
      if (error instanceof DOMException) {
        setPersistence({
          ok: false,
          error: formatPersistenceError('Ошибка записи в базу', error),
          failedAt: Date.now(),
        });
      }
      throw error;
    }
  });
  wrote();
}

/** Полная замена состояния (восстановление из файла «заменить всё»). */
export async function replaceAll(next: AppState): Promise<void> {
  await serial(async () => {
    try {
      await saveFullState(next);
      const fresh = await loadState();
      if (fresh) setCurrent(fresh);
      clearPersistenceError();
    } catch (error: unknown) {
      setPersistence({
        ok: false,
        error: formatPersistenceError('Не удалось сохранить состояние', error),
        failedAt: Date.now(),
      });
      throw error;
    }
  });
  wrote();
}

/** Хук: текущее состояние, null пока база открывается. */
export function useLiveState(): AppState | null {
  const [state, setState] = useState<AppState | null>(current);
  useEffect(() => {
    setState(current);
    return subscribe(() => setState(current));
  }, []);
  return state;
}

/** Хук: статус сохранения в IndexedDB (для отображения ошибок записи в UI). */
export function usePersistenceStatus(): PersistenceStatus {
  const [status, setStatus] = useState<PersistenceStatus>(persistenceStatus);
  useEffect(() => {
    setStatus(persistenceStatus);
    return subscribePersistence(() => setStatus(persistenceStatus));
  }, []);
  return status;
}
