// src/store/db.ts
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  SCHEMA_VERSION,
  type Account,
  type AppEvent,
  type AppState,
  type Container,
  type DocRecord,
  type Item,
  type Meta,
  type Movement,
  type RecordId,
  type Rule,
  type Versioned,
} from '../domain/types';
import { nowIso } from '../domain/time';

export const DB_NAME = 'jp-los';
/** 1 — деньги и домен. 2 — хранилище docs для всех остальных данных. */
const DB_VERSION = 2;
const META_KEY = 'state';

interface LifeDb extends DBSchema {
  meta: { key: string; value: Meta };
  items: { key: RecordId; value: Item };
  containers: { key: RecordId; value: Container };
  rules: { key: RecordId; value: Rule };
  accounts: { key: RecordId; value: Account };
  movements: { key: RecordId; value: Movement; indexes: { 'by-day': string } };
  events: { key: RecordId; value: AppEvent; indexes: { 'by-day': string } };
  docs: { key: RecordId; value: DocRecord; indexes: { 'by-col': string } };
}

type Db = IDBPDatabase<LifeDb>;

const STORES = [
  'meta',
  'items',
  'containers',
  'rules',
  'accounts',
  'movements',
  'events',
  'docs',
] as const;

let dbPromise: Promise<Db> | null = null;

export function openLifeDb(): Promise<Db> {
  if (dbPromise === null) {
    dbPromise = openDB<LifeDb>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore('meta');
          db.createObjectStore('items', { keyPath: 'id' });
          db.createObjectStore('containers', { keyPath: 'id' });
          db.createObjectStore('rules', { keyPath: 'id' });
          db.createObjectStore('accounts', { keyPath: 'id' });
          db.createObjectStore('movements', { keyPath: 'id' }).createIndex('by-day', 'day');
          db.createObjectStore('events', { keyPath: 'id' }).createIndex('by-day', 'day');
        }
        if (oldVersion < 2) {
          db.createObjectStore('docs', { keyPath: 'id' }).createIndex('by-col', 'col');
        }
      },
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** Сбрасывает кэш подключения (полезно в тестах и после восстановления базы). */
export function resetLifeDbCache(): void {
  dbPromise = null;
}

/** Просит браузер не удалять данные при нехватке места. Вызвать один раз при старте. */
export async function requestPersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

function byId<T extends { id: RecordId }>(rows: T[]): Record<RecordId, T> {
  const out: Record<RecordId, T> = {};
  for (const r of rows) out[r.id] = r;
  return out;
}

/** Возвращает null, если база пустая (первый запуск). */
export async function loadState(): Promise<AppState | null> {
  const db = await openLifeDb();
  const tx = db.transaction(STORES, 'readonly');
  const meta = await tx.objectStore('meta').get(META_KEY);
  if (!meta) {
    await tx.done;
    return null;
  }
  const [items, containers, rules, accounts, movements, events, docs] = await Promise.all([
    tx.objectStore('items').getAll(),
    tx.objectStore('containers').getAll(),
    tx.objectStore('rules').getAll(),
    tx.objectStore('accounts').getAll(),
    tx.objectStore('movements').getAll(),
    tx.objectStore('events').getAll(),
    tx.objectStore('docs').getAll(),
  ]);
  await tx.done;
  return {
    schemaVersion: SCHEMA_VERSION,
    meta,
    items: byId(items),
    containers: byId(containers),
    rules: byId(rules),
    accounts: byId(accounts),
    movements: byId(movements),
    events: byId(events),
    docs: byId(docs),
  };
}

/** Частичное обновление. Все записи — в одной readwrite-транзакции: либо всё, либо ничего. */
export interface StateChange {
  meta?: Meta;
  items?: Item[];
  containers?: Container[];
  rules?: Rule[];
  accounts?: Account[];
  movements?: Movement[];
  events?: AppEvent[];
  docs?: DocRecord[];
}

export async function commitChange(change: StateChange): Promise<void> {
  const db = await openLifeDb();
  const tx = db.transaction(STORES, 'readwrite');
  const ops: Promise<unknown>[] = [];

  if (change.meta) ops.push(tx.objectStore('meta').put(change.meta, META_KEY));
  for (const r of change.items ?? []) ops.push(tx.objectStore('items').put(r));
  for (const r of change.containers ?? []) ops.push(tx.objectStore('containers').put(r));
  for (const r of change.rules ?? []) ops.push(tx.objectStore('rules').put(r));
  for (const r of change.accounts ?? []) ops.push(tx.objectStore('accounts').put(r));
  for (const r of change.movements ?? []) ops.push(tx.objectStore('movements').put(r));
  for (const r of change.docs ?? []) ops.push(tx.objectStore('docs').put(r));

  const clearedAt = change.meta?.eventsClearedAt;
  const eventsStore = tx.objectStore('events');
  if (clearedAt !== undefined) {
    const existing = await eventsStore.getAll();
    for (const ev of existing) {
      if (ev.t <= clearedAt) ops.push(eventsStore.delete(ev.id));
    }
  }
  for (const r of change.events ?? []) {
    if (clearedAt !== undefined && r.t <= clearedAt) continue;
    ops.push(eventsStore.put(r));
  }

  ops.push(tx.done);
  await Promise.all(ops);
}

/**
 * Основная операция: движение, обновлённые счета и событие журнала — одной транзакцией.
 * Баланс считается из движений, но запись счёта поднимает его `v`, чтобы синк увидел изменение.
 */
export function commitMovement(
  movement: Movement,
  accounts: Account[],
  event: AppEvent,
): Promise<void> {
  return commitChange({ movements: [movement], accounts, events: [event] });
}

/** Полная перезапись всех хранилищ. Для первого запуска и для «Заменить всё из файла». */
export async function saveFullState(state: AppState): Promise<void> {
  const db = await openLifeDb();
  const tx = db.transaction(STORES, 'readwrite');
  const items = tx.objectStore('items');
  const containers = tx.objectStore('containers');
  const rules = tx.objectStore('rules');
  const accounts = tx.objectStore('accounts');
  const movements = tx.objectStore('movements');
  const events = tx.objectStore('events');
  const docs = tx.objectStore('docs');

  const ops: Promise<unknown>[] = [
    tx.objectStore('meta').put(state.meta, META_KEY),
    items.clear(),
    containers.clear(),
    rules.clear(),
    accounts.clear(),
    movements.clear(),
    events.clear(),
    docs.clear(),
  ];
  for (const r of Object.values(state.items)) ops.push(items.put(r));
  for (const r of Object.values(state.containers)) ops.push(containers.put(r));
  for (const r of Object.values(state.rules)) ops.push(rules.put(r));
  for (const r of Object.values(state.accounts)) ops.push(accounts.put(r));
  for (const r of Object.values(state.movements)) ops.push(movements.put(r));
  for (const r of Object.values(state.events)) ops.push(events.put(r));
  for (const r of Object.values(state.docs)) ops.push(docs.put(r));

  ops.push(tx.done);
  await Promise.all(ops);
}

/** Поднимает версию записи и ставит автора и время. Использовать при каждой правке. */
export function touch<T extends Versioned>(record: T, by: string): T {
  return { ...record, v: record.v + 1, u: nowIso(), by };
}