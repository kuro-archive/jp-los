import type { AppState } from '../domain/types';
import { nowIso } from '../domain/time';
import { normalizeState } from '../store/schema';
import { kvGet, kvSet } from '../ui/dash/store';

export const SNAPSHOTS_KV_KEY = 'sync_pre_pull_snapshots_v1';
export const MAX_PRE_PULL_SNAPSHOTS = 5;

export interface PrePullSnapshot {
  readonly id: string;
  readonly createdAt: string;
  readonly gistVersion: string | null;
  readonly docsCount: number;
  readonly movementsCount: number;
  readonly state: AppState;
}

const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function subscribeSnapshots(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Pure helper: добавляет новый снимок в начало списка и обрезает до лимита (по умолчанию 5). */
export function appendSnapshotList(
  prev: readonly PrePullSnapshot[],
  state: AppState,
  gistVersion: string | null = null,
  createdAt: string = nowIso(),
  maxCount: number = MAX_PRE_PULL_SNAPSHOTS,
): PrePullSnapshot[] {
  const docsCount = Object.values(state.docs).filter((d) => !d.del).length;
  const movementsCount = Object.values(state.movements).filter((m) => !m.del).length;
  const id = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const entry: PrePullSnapshot = {
    id,
    createdAt,
    gistVersion,
    docsCount,
    movementsCount,
    state: structuredClone(state),
  };
  return [entry, ...prev].slice(0, Math.max(1, maxCount));
}

export async function listPrePullSnapshots(): Promise<PrePullSnapshot[]> {
  try {
    const raw = await kvGet(SNAPSHOTS_KV_KEY);
    if (!Array.isArray(raw)) return [];
    const out: PrePullSnapshot[] = [];
    for (const item of raw) {
      if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['createdAt'] !== 'string') {
        continue;
      }
      try {
        const validState = normalizeState(item['state'], 'Снимок отката');
        out.push({
          id: item['id'],
          createdAt: item['createdAt'],
          gistVersion: typeof item['gistVersion'] === 'string' ? item['gistVersion'] : null,
          docsCount:
            typeof item['docsCount'] === 'number'
              ? item['docsCount']
              : Object.values(validState.docs).filter((d) => !d.del).length,
          movementsCount:
            typeof item['movementsCount'] === 'number'
              ? item['movementsCount']
              : Object.values(validState.movements).filter((m) => !m.del).length,
          state: validState,
        });
      } catch {
        // пропускаем битый элемент, не ломая остальные снимки
      }
    }
    return out.slice(0, MAX_PRE_PULL_SNAPSHOTS);
  } catch {
    return [];
  }
}

/** Сохраняет локальный снимок перед Pull из Gist в IndexedDB (хранятся последние 5). */
export async function savePrePullSnapshot(
  state: AppState,
  gistVersion: string | null = null,
): Promise<PrePullSnapshot | null> {
  try {
    const current = await listPrePullSnapshots();
    const next = appendSnapshotList(current, state, gistVersion);
    await kvSet(SNAPSHOTS_KV_KEY, next);
    emit();
    return next[0] ?? null;
  } catch {
    // В окружении без IndexedDB (например, unit-тесты в Node) тихо продолжаем синк.
    return null;
  }
}
