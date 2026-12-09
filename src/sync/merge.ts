import {
  SCHEMA_VERSION,
  type AppEvent,
  type AppState,
  type Iso,
  type Meta,
  type RecordId,
  type Versioned,
} from '../domain/types';
import { canonicalStringify, cmpStr } from './canonical';

/**
 * Детерминированный коммутативный выбор записи (не зависит от порядка аргументов):
 * 1) большая версия `v`
 * 2) более позднее время правки `u`
 * 3) лексикографически больший идентификатор автора `by`
 * 4) лексикографически больший канонический JSON payload
 */
function pickNewer<T extends Versioned>(a: T, b: T): T {
  if (a.v !== b.v) return b.v > a.v ? b : a;
  const uCmp = cmpStr(a.u, b.u);
  if (uCmp !== 0) return uCmp < 0 ? b : a;
  const byCmp = cmpStr(a.by, b.by);
  if (byCmp !== 0) return byCmp < 0 ? b : a;
  const payloadCmp = cmpStr(canonicalStringify(a), canonicalStringify(b));
  return payloadCmp < 0 ? b : a;
}

function mergeRecords<T extends Versioned>(
  local: Record<RecordId, T>,
  remote: Record<RecordId, T>,
): Record<RecordId, T> {
  const out: Record<RecordId, T> = Object.create(null) as Record<RecordId, T>;
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const id of [...keys].sort(cmpStr)) {
    const l = local[id];
    const r = remote[id];
    if (l && r) out[id] = pickNewer(l, r);
    else if (l) out[id] = l;
    else if (r) out[id] = r;
  }
  return { ...out };
}

function pickEvent(a: AppEvent, b: AppEvent): AppEvent {
  const tCmp = cmpStr(a.t, b.t);
  if (tCmp !== 0) return tCmp < 0 ? b : a;
  const byCmp = cmpStr(a.by, b.by);
  if (byCmp !== 0) return byCmp < 0 ? b : a;
  const payloadCmp = cmpStr(canonicalStringify(a), canonicalStringify(b));
  return payloadCmp < 0 ? b : a;
}

function mergeEvents(
  local: Record<RecordId, AppEvent>,
  remote: Record<RecordId, AppEvent>,
  clearedAt: Iso | undefined,
): Record<RecordId, AppEvent> {
  const out: Record<RecordId, AppEvent> = {};
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const id of [...keys].sort(cmpStr)) {
    const l = local[id];
    const r = remote[id];
    const chosen = l && r ? pickEvent(l, r) : (l ?? r);
    if (!chosen) continue;
    if (clearedAt !== undefined && cmpStr(chosen.t, clearedAt) <= 0) continue;
    out[id] = chosen;
  }
  return out;
}

function maxIso(a: Iso | undefined, b: Iso | undefined): Iso | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return cmpStr(a, b) >= 0 ? a : b;
}

/**
 * Коммутативное слияние Meta:
 * - Курсы: по каждой валюте берём запись с самой поздней датой `asOf` (при равенстве — больший `rateMicro`).
 * - Скалярные поля (лимит месяца и др.): с той стороны, где `u` позже (при равенстве — детерминированный tie-breaker).
 * - `createdAt`: самый ранний из двух.
 * - `eventsClearedAt`: самый поздний порог очистки событий (если задан хотя бы на одной стороне).
 */
function mergeMeta(local: Meta, remote: Meta): Meta {
  const latest = new Map<string, Meta['rates'][number]>();
  for (const r of [...local.rates, ...remote.rates]) {
    const prev = latest.get(r.cur);
    if (
      !prev ||
      cmpStr(r.asOf, prev.asOf) > 0 ||
      (r.asOf === prev.asOf && r.rateMicro > prev.rateMicro)
    ) {
      latest.set(r.cur, r);
    }
  }
  const sortedRates = [...latest.values()].sort((a, b) => cmpStr(a.cur, b.cur));

  const uCmp = cmpStr(local.u ?? '', remote.u ?? '');
  let base: Meta;
  if (uCmp !== 0) {
    base = uCmp < 0 ? remote : local;
  } else if (local.monthlyExpenseLimit !== remote.monthlyExpenseLimit) {
    base = remote.monthlyExpenseLimit > local.monthlyExpenseLimit ? remote : local;
  } else {
    const localScalar = canonicalStringify({
      baseCur: local.baseCur,
      monthlyExpenseLimit: local.monthlyExpenseLimit,
      u: local.u,
    });
    const remoteScalar = canonicalStringify({
      baseCur: remote.baseCur,
      monthlyExpenseLimit: remote.monthlyExpenseLimit,
      u: remote.u,
    });
    base = cmpStr(localScalar, remoteScalar) < 0 ? remote : local;
  }

  const eventsClearedAt = maxIso(local.eventsClearedAt, remote.eventsClearedAt);
  const createdAt = cmpStr(local.createdAt, remote.createdAt) <= 0 ? local.createdAt : remote.createdAt;

  return {
    baseCur: base.baseCur,
    rates: sortedRates,
    monthlyExpenseLimit: base.monthlyExpenseLimit,
    createdAt,
    ...(base.u !== undefined ? { u: base.u } : {}),
    ...(eventsClearedAt !== undefined ? { eventsClearedAt } : {}),
  };
}

export function mergeStates(local: AppState, remote: AppState): AppState {
  const meta = mergeMeta(local.meta, remote.meta);
  return {
    schemaVersion: SCHEMA_VERSION,
    meta,
    items: mergeRecords(local.items, remote.items),
    containers: mergeRecords(local.containers, remote.containers),
    rules: mergeRecords(local.rules, remote.rules),
    accounts: mergeRecords(local.accounts, remote.accounts),
    movements: mergeRecords(local.movements, remote.movements),
    events: mergeEvents(local.events, remote.events, meta.eventsClearedAt),
    docs: mergeRecords(local.docs, remote.docs),
  };
}
