import { nowIso } from '../domain/time';
import type { AppState, DocRecord } from '../domain/types';

/* Коллекции поверх DocRecord.
 * Интерфейс работает с обычными массивами и словарями, а здесь они превращаются
 * в версионированные записи: новая запись — v1, изменённая — v+1, исчезнувшая — tombstone.
 * Так любая правка в любой коллекции попадает в синк отдельной записью и сливается
 * с правками других устройств по записи, а не целиком. */

export type Guard<T> = (v: unknown) => v is T;

export function docId(col: string, key: string): string {
  return `${col}:${key}`;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function created(col: string, key: string, data: unknown, o: number, by: string): DocRecord {
  return { id: docId(col, key), col, o, data, v: 1, u: nowIso(), by, del: false };
}

function changed(rec: DocRecord, data: unknown, by: string): DocRecord {
  return { ...rec, data, del: false, v: rec.v + 1, u: nowIso(), by };
}

function removed(rec: DocRecord, by: string): DocRecord {
  return { ...rec, del: true, v: rec.v + 1, u: nowIso(), by };
}

/** Все записи коллекции, включая удалённые. */
export function colDocs(state: AppState, col: string): DocRecord[] {
  const out: DocRecord[] = [];
  for (const d of Object.values(state.docs)) if (d.col === col) out.push(d);
  return out;
}

function liveSorted(state: AppState, col: string): DocRecord[] {
  return colDocs(state, col)
    .filter((d) => !d.del)
    .sort((a, b) => a.o - b.o || a.id.localeCompare(b.id));
}

/* ---------- списки: элементы с полем id ---------- */

export function readList<T extends { readonly id: string }>(state: AppState, col: string, guard: Guard<T>): T[] {
  const out: T[] = [];
  for (const d of liveSorted(state, col)) if (guard(d.data)) out.push(d.data);
  return out;
}

/**
 * Разница между текущей коллекцией и новым массивом.
 * Порядок новых элементов: вставленные перед всеми существующими получают o меньше минимума,
 * остальные — больше максимума. Существующие элементы свой o не меняют.
 */
export function diffList<T extends { readonly id: string }>(
  state: AppState,
  col: string,
  next: readonly T[],
  by: string,
): DocRecord[] {
  const all = new Map(colDocs(state, col).map((d) => [d.id, d]));
  const live = [...all.values()].filter((d) => !d.del);
  let minO = live.reduce((m, d) => Math.min(m, d.o), 0);
  let maxO = live.reduce((m, d) => Math.max(m, d.o), 0);

  let leading = 0;
  for (const item of next) {
    const rec = all.get(docId(col, item.id));
    if (rec && !rec.del) break;
    leading++;
  }
  if (leading === next.length) leading = live.length === 0 ? 0 : leading;

  const out: DocRecord[] = [];
  const seen = new Set<string>();
  next.forEach((item, index) => {
    const id = docId(col, item.id);
    if (seen.has(id)) return;
    seen.add(id);
    const rec = all.get(id);
    if (rec && !rec.del) {
      if (!same(rec.data, item)) out.push(changed(rec, item, by));
      return;
    }
    const o = index < leading ? minO - leading + index : ++maxO;
    if (rec) out.push({ ...changed(rec, item, by), o });
    else out.push(created(col, item.id, item, o, by));
  });
  minO -= leading;

  for (const rec of live) if (!seen.has(rec.id)) out.push(removed(rec, by));
  return out;
}

/* ---------- словари: ключ → значение (ритм дня по датам, минуты фокуса) ---------- */

export function readMap<T>(state: AppState, col: string, guard: Guard<T>): Record<string, T> {
  const out: Record<string, T> = {};
  const prefix = `${col}:`;
  for (const d of liveSorted(state, col)) {
    if (guard(d.data)) out[d.id.slice(prefix.length)] = d.data;
  }
  return out;
}

export function diffMap<T>(
  state: AppState,
  col: string,
  next: Readonly<Record<string, T>>,
  by: string,
): DocRecord[] {
  const out: DocRecord[] = [];
  const keys = new Set(Object.keys(next));
  for (const [key, value] of Object.entries(next)) {
    const rec = state.docs[docId(col, key)];
    if (!rec) out.push(created(col, key, value, 0, by));
    else if (rec.del || !same(rec.data, value)) out.push(changed(rec, value, by));
  }
  const prefix = `${col}:`;
  for (const rec of colDocs(state, col)) {
    if (!rec.del && !keys.has(rec.id.slice(prefix.length))) out.push(removed(rec, by));
  }
  return out;
}

/* ---------- одиночные документы (блокнот, «Сейчас», настройки) ---------- */

const ONE = 'main';

export function readOne<T>(state: AppState, col: string, guard: Guard<T>, fallback: T): T {
  const rec = state.docs[docId(col, ONE)];
  return rec && !rec.del && guard(rec.data) ? rec.data : fallback;
}

export function diffOne<T>(state: AppState, col: string, next: T, by: string): DocRecord[] {
  const rec = state.docs[docId(col, ONE)];
  if (!rec) return [created(col, ONE, next, 0, by)];
  if (rec.del || !same(rec.data, next)) return [changed(rec, next, by)];
  return [];
}

/* ---------- сиды ---------- */

/**
 * Стартовые записи с детерминированными id. Добавляются только те, которых в базе
 * нет вообще (даже удалённых): удалённое пользователем не воскресает,
 * а одинаковые сиды на двух устройствах сливаются в одну запись.
 */
export function seedList<T extends { readonly id: string }>(
  state: AppState,
  col: string,
  items: readonly T[],
  by: string,
): DocRecord[] {
  const out: DocRecord[] = [];
  items.forEach((item, index) => {
    if (state.docs[docId(col, item.id)] === undefined) out.push(created(col, item.id, item, index, by));
  });
  return out;
}

export function seedOne<T>(state: AppState, col: string, value: T, by: string): DocRecord[] {
  return state.docs[docId(col, ONE)] === undefined ? [created(col, ONE, value, 0, by)] : [];
}
