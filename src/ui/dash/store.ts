import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

interface UiDb extends DBSchema {
  kv: { key: string; value: unknown };
  covers: { key: string; value: Blob };
}

let dbPromise: Promise<IDBPDatabase<UiDb>> | null = null;

function db(): Promise<IDBPDatabase<UiDb>> {
  if (dbPromise === null) {
    dbPromise = openDB<UiDb>('jp-los-ui', 1, {
      upgrade(database) {
        database.createObjectStore('kv');
        database.createObjectStore('covers');
      },
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export function resetUiDbCache(): void {
  dbPromise = null;
}

export async function kvGet(key: string): Promise<unknown> {
  return (await db()).get('kv', key);
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  await (await db()).put('kv', value, key);
}

export async function coverPut(slot: string, blob: Blob): Promise<void> {
  await (await db()).put('covers', blob, slot);
}

export async function coverDelete(slot: string): Promise<void> {
  await (await db()).delete('covers', slot);
}

export async function coverAll(): Promise<Array<readonly [string, Blob]>> {
  const database = await db();
  const tx = database.transaction('covers');
  const keys = await tx.store.getAllKeys();
  const values = await tx.store.getAll();
  await tx.done;
  const out: Array<readonly [string, Blob]> = [];
  keys.forEach((key, index) => {
    const blob = values[index];
    if (blob !== undefined) out.push([key, blob]);
  });
  return out;
}