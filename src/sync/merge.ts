import {
  SCHEMA_VERSION,
  type AppState,
  type Meta,
  type RecordId,
  type Versioned,
} from '../domain/types';

/**
 * Побеждает большая версия. При равной версии — более поздняя `u`.
 * При полном равенстве остаётся локальная запись.
 */
function pickNewer<T extends Versioned>(local: T, remote: T): T {
  if (local.v !== remote.v) return remote.v > local.v ? remote : local;
  if (local.u !== remote.u) return remote.u > local.u ? remote : local;
  return local;
}

function mergeRecords<T extends Versioned>(
  local: Record<RecordId, T>,
  remote: Record<RecordId, T>,
): Record<RecordId, T> {
  const out: Record<RecordId, T> = { ...local };
  for (const [id, r] of Object.entries(remote)) {
    const l = out[id];
    out[id] = l ? pickNewer(l, r) : r;
  }
  return out;
}

/**
 * Курсы: по каждой валюте берём запись с самой поздней датой.
 * Скалярные поля (базовая валюта, лимит) берём с той стороны, где правка позже (`u`).
 * Если ни одна сторона не знает времени правки, остаётся локальная.
 */
function mergeMeta(local: Meta, remote: Meta): Meta {
  const latest = new Map<string, Meta['rates'][number]>();
  for (const r of [...local.rates, ...remote.rates]) {
    const prev = latest.get(r.cur);
    if (!prev || r.asOf > prev.asOf) latest.set(r.cur, r);
  }
  const remoteNewer = (remote.u ?? '') > (local.u ?? '');
  const base = remoteNewer ? remote : local;
  return {
    ...base,
    rates: [...latest.values()],
    createdAt: local.createdAt <= remote.createdAt ? local.createdAt : remote.createdAt,
  };
}

export function mergeStates(local: AppState, remote: AppState): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: mergeMeta(local.meta, remote.meta),
    items: mergeRecords(local.items, remote.items),
    containers: mergeRecords(local.containers, remote.containers),
    rules: mergeRecords(local.rules, remote.rules),
    accounts: mergeRecords(local.accounts, remote.accounts),
    movements: mergeRecords(local.movements, remote.movements),
    // События неизменяемы: объединяем по id, ничего не теряем.
    events: { ...remote.events, ...local.events },
    docs: mergeRecords(local.docs, remote.docs),
  };
}