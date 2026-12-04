import { useEffect, useState } from 'preact/hooks';
import { nowIso } from '../domain/time';
import type { AppState, DocRecord, Meta } from '../domain/types';
import { commitChange, loadState, requestPersistence, saveFullState } from './db';
import { seedState } from './seed';

/* Единственный источник состояния в памяти.
 * Все чтения и записи IndexedDB идут через serial(): перечитывание базы
 * никогда не обгонит незавершённую запись, а синк не затрёт свежую правку. */

type Listener = () => void;

let current: AppState | null = null;
const listeners = new Set<Listener>();
const writeHooks = new Set<Listener>();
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

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Вызывается после каждой локальной записи. Сюда подписан автосинк. */
export function onLocalWrite(fn: Listener): () => void {
  writeHooks.add(fn);
  return () => writeHooks.delete(fn);
}

function emit(): void {
  for (const fn of listeners) fn();
}

function wrote(): void {
  for (const fn of writeHooks) fn();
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
    void requestPersistence();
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
    setCurrent(s);
    return s;
  });
}

/**
 * Записать документы. Память обновляется сразу (интерфейс не ждёт IndexedDB),
 * запись в базу встаёт в очередь.
 */
export function putDocs(records: readonly DocRecord[]): Promise<void> {
  if (current === null || records.length === 0) return Promise.resolve();
  const docs = { ...current.docs };
  for (const r of records) docs[r.id] = r;
  setCurrent({ ...current, docs });
  const job = serial(() => commitChange({ docs: [...records] }));
  job.then(wrote).catch((error: unknown) => console.error('jp-los: документы не сохранены', error));
  return job;
}

/** Правка скалярных полей Meta (лимит месяца, курсы). */
export function patchMeta(patch: Partial<Omit<Meta, 'u' | 'createdAt' | 'baseCur'>>): Promise<void> {
  if (current === null) return Promise.resolve();
  const meta: Meta = { ...current.meta, ...patch, u: nowIso() };
  setCurrent({ ...current, meta });
  const job = serial(() => commitChange({ meta }));
  job.then(wrote).catch((error: unknown) => console.error('jp-los: настройки не сохранены', error));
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
    await job(s);
    const fresh = await loadState();
    if (fresh) setCurrent(fresh);
  });
  wrote();
}

/** Полная замена состояния (восстановление из файла «заменить всё»). */
export async function replaceAll(next: AppState): Promise<void> {
  await serial(async () => {
    await saveFullState(next);
    const fresh = await loadState();
    if (fresh) setCurrent(fresh);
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
