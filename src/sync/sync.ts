import { commitChange, loadState } from '../store/db';
import { serial, setAfterSync } from '../store/live';
import type { AppState, RecordId, Versioned } from '../domain/types';
import { mergeStates } from './merge';
import { savePrePullSnapshot } from './snapshots';
import {
  GistError,
  SyncConflict,
  currentVersion,
  fetchRemote,
  writeRemote,
  type SyncConfig,
} from './gist';

const MAX_ATTEMPTS = 3;

export interface SyncResult {
  pushed: boolean;
  /** Сколько записей пришло с другого устройства. */
  pulled: number;
}

/** Повторяем конфликт версий, 5xx, 429 и отсутствие сети. Остальное (401, 404, битый JSON) — сразу ошибка. */
function isRetryable(e: unknown): boolean {
  if (e instanceof SyncConflict) return true;
  if (e instanceof GistError) return e.status >= 500 || e.status === 429;
  return e instanceof TypeError; // fetch бросает TypeError при отсутствии сети
}

function stamp<T extends Versioned>(rows: Record<RecordId, T>): string {
  return Object.keys(rows)
    .sort()
    .map((id) => {
      const r = rows[id];
      return r ? `${id}@${r.v}.${r.u}.${r.del ? 1 : 0}` : id;
    })
    .join('|');
}

/**
 * Отпечаток состояния, не зависящий от порядка ключей в JSON.
 * Два снимка с одинаковым отпечатком несут одни и те же версии всех записей.
 */
export function fingerprint(s: AppState): string {
  return [
    JSON.stringify({ ...s.meta, rates: [...s.meta.rates].sort((a, b) => a.cur.localeCompare(b.cur)) }),
    stamp(s.items),
    stamp(s.containers),
    stamp(s.rules),
    stamp(s.accounts),
    stamp(s.movements),
    Object.keys(s.events).sort().join('|'),
    stamp(s.docs),
  ].join('\n');
}

function countIncoming(local: AppState, merged: AppState): number {
  let n = 0;
  const sections = ['items', 'containers', 'rules', 'accounts', 'movements', 'docs'] as const;
  for (const key of sections) {
    const before = local[key] as Record<RecordId, Versioned>;
    const after = merged[key] as Record<RecordId, Versioned>;
    for (const [id, r] of Object.entries(after)) {
      const l = before[id];
      if (!l || l.v !== r.v || l.u !== r.u) n++;
    }
  }
  for (const id of Object.keys(merged.events)) if (!(id in local.events)) n++;
  return n;
}

async function attempt(
  cfg: SyncConfig,
  local: AppState,
): Promise<{ merged: AppState; pushed: boolean; remoteVersion: string | null }> {
  const remote = await fetchRemote(cfg);
  const merged = remote.state ? mergeStates(local, remote.state) : local;
  const changed = !remote.state || fingerprint(merged) !== fingerprint(remote.state);
  if (!changed) return { merged, pushed: false, remoteVersion: remote.version };

  // Между чтением и записью кто-то мог записать новую версию. Тогда повторяем весь цикл.
  const latest = await currentVersion(cfg);
  if (latest !== remote.version) {
    throw new SyncConflict('Gist изменился во время синка');
  }
  await writeRemote(cfg, merged);
  return { merged, pushed: true, remoteVersion: remote.version };
}

/**
 * Пишет слияние в IndexedDB как upsert: записи, созданные локально во время синка,
 * не удаляются. Перед каждым Pull сохраняет точку отката (до 5 последних снимков).
 */
function applyLocal(merged: AppState, remoteVersion: string | null): Promise<number> {
  return serial(async () => {
    const fresh = await loadState();
    if (fresh && remoteVersion !== null) {
      await savePrePullSnapshot(fresh, remoteVersion);
    }
    const final = fresh ? mergeStates(fresh, merged) : merged;
    await commitChange({
      meta: final.meta,
      items: Object.values(final.items),
      containers: Object.values(final.containers),
      rules: Object.values(final.rules),
      accounts: Object.values(final.accounts),
      movements: Object.values(final.movements),
      events: Object.values(final.events),
      docs: Object.values(final.docs),
    });
    const pulled = fresh ? countIncoming(fresh, final) : 0;
    const after = await loadState();
    if (after) setAfterSync(after);
    return pulled;
  });
}

export async function syncNow(cfg: SyncConfig): Promise<SyncResult> {
  for (let n = 1; ; n++) {
    try {
      const local = await serial(() => loadState());
      if (!local) throw new Error('Локальная база пуста: открой приложение и дождись загрузки');
      const { merged, pushed, remoteVersion } = await attempt(cfg, local);
      const pulled = await applyLocal(merged, remoteVersion);
      return { pushed, pulled };
    } catch (e: unknown) {
      if (n >= MAX_ATTEMPTS || !isRetryable(e)) throw e;
      await new Promise((resolve) => setTimeout(resolve, 300 * n));
    }
  }
}