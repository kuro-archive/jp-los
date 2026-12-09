import { commitChange, loadState } from '../store/db';
import { deviceId, serial, setAfterSync } from '../store/live';
import type { AppState, RecordId, Versioned } from '../domain/types';
import { canonicalStringify, cmpStr } from './canonical';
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

const MAX_ATTEMPTS = 4;
/** Сколько файлов других устройств оставляем без удаления (ПК, телефон, планшет и т.д.). */
export const MAX_OTHER_DEVICE_FILES = 4;
/** Файл чужого устройства старше этого возраста (при условии, что его данные уже в head) удаляется как брошенный. */
export const STALE_DEVICE_FILE_MS = 14 * 24 * 60 * 60 * 1000;

export interface SyncResult {
  pushed: boolean;
  /** Сколько записей пришло с другого устройства. */
  pulled: number;
}

export interface SyncOptions {
  /** Идентификатор устройства-писателя (для файла jp-los-dev-<writerId>.json). */
  writerId?: string;
  maxAttempts?: number;
  retryDelayMs?: number;
  /** Текущее время в мс для расчёта устаревших device-файлов (для тестов). */
  nowMs?: number;
  /** Переопределение чтения/применения локального состояния (для детерминированных тестов). */
  readLocal?: () => Promise<AppState | null>;
  applyMerged?: (merged: AppState, remoteVersion: string | null) => Promise<number>;
}

/** Повторяем конфликт версий, 5xx, 429 и отсутствие сети. Остальное (401, 404, битый JSON) — сразу ошибка. */
function isRetryable(e: unknown): boolean {
  if (e instanceof SyncConflict) return true;
  if (e instanceof GistError) return e.status >= 500 || e.status === 429;
  return e instanceof TypeError; // fetch бросает TypeError при отсутствии сети
}

/**
 * Полный канонический отпечаток состояния (включая payload всех записей и событий),
 * не зависящий от порядка ключей в JSON.
 */
export function fingerprint(s: AppState): string {
  const normalizedMeta = {
    ...s.meta,
    rates: [...s.meta.rates].sort(
      (a, b) => cmpStr(a.cur, b.cur) || cmpStr(a.asOf, b.asOf) || a.rateMicro - b.rateMicro,
    ),
  };
  return [
    canonicalStringify(normalizedMeta),
    canonicalStringify(s.items),
    canonicalStringify(s.containers),
    canonicalStringify(s.rules),
    canonicalStringify(s.accounts),
    canonicalStringify(s.movements),
    canonicalStringify(s.events),
    canonicalStringify(s.docs),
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
      if (!l || l.v !== r.v || l.u !== r.u || canonicalStringify(l) !== canonicalStringify(r)) n++;
    }
  }
  for (const [id, evt] of Object.entries(merged.events)) {
    const prev = local.events[id];
    if (!prev || canonicalStringify(prev) !== canonicalStringify(evt)) n++;
  }
  return n;
}

/** Наиболее поздняя временная метка в снимке состояния (для определения брошенных device-файлов). */
function stateLatestMs(s: AppState): number {
  let latest = Date.parse(s.meta.createdAt) || 0;
  const check = (iso: string | undefined): void => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > latest) latest = ms;
  };
  check(s.meta.u);
  check(s.meta.eventsClearedAt);
  for (const key of ['items', 'containers', 'rules', 'accounts', 'movements', 'docs'] as const) {
    const recMap = s[key] as Record<RecordId, Versioned>;
    for (const r of Object.values(recMap)) check(r.u);
  }
  for (const ev of Object.values(s.events)) check(ev.t);
  return latest;
}

/**
 * Выбирает брошенные файлы других устройств для безопасного GC:
 * - удаляются только файлы, целиком поглощённые текущим `merged`;
 * - активные свежие файлы (до MAX_OTHER_DEVICE_FILES устройств младше STALE_DEVICE_FILE_MS)
 *   НИКОГДА не удаляются — это исключает пинг-понг между ПК/телефоном и гонку удаления при параллельном PATCH.
 */
function pickStaleDominatedDeviceFiles(
  otherDeviceStates: Record<string, AppState>,
  merged: AppState,
  mergedFp: string,
  nowMs: number,
): string[] {
  const entries = Object.entries(otherDeviceStates)
    .map(([name, st]) => ({ name, st, latestMs: stateLatestMs(st) }))
    .sort((a, b) => b.latestMs - a.latestMs || cmpStr(a.name, b.name));

  const toDelete: string[] = [];
  entries.forEach(({ name, st, latestMs }, idx) => {
    const isExcess = idx >= MAX_OTHER_DEVICE_FILES;
    const isStale = nowMs - latestMs >= STALE_DEVICE_FILE_MS;
    if (!isExcess && !isStale) return;
    if (fingerprint(mergeStates(merged, st)) === mergedFp) {
      toDelete.push(name);
    }
  });
  return toDelete;
}

async function attempt(
  cfg: SyncConfig,
  local: AppState,
  writerId: string,
  nowMs: number,
): Promise<{ merged: AppState; pushed: boolean; remoteVersion: string | null }> {
  const remote = await fetchRemote(cfg, writerId);
  const merged = remote.state ? mergeStates(local, remote.state) : local;
  const mergedFp = fingerprint(merged);
  const headMatches = remote.headState !== null && mergedFp === fingerprint(remote.headState);
  const ownMatches = remote.ownDeviceState !== null && mergedFp === fingerprint(remote.ownDeviceState);

  const staleDominated = pickStaleDominatedDeviceFiles(
    remote.otherDeviceStates,
    merged,
    mergedFp,
    nowMs,
  );

  if (headMatches && ownMatches && staleDominated.length === 0) {
    return { merged, pushed: false, remoteVersion: remote.version };
  }

  // Быстрая проверка перед PATCH: если Gist уже ушёл вперёд, сразу повторяем цикл.
  const latest = await currentVersion(cfg);
  if (latest !== remote.version) {
    throw new SyncConflict('Gist изменился во время синка');
  }

  // Пишем одновременно в изолированный файл устройства и в общий head.
  // Активные файлы других устройств не удаляем, поэтому параллельный PATCH другого клиента
  // никогда не затрётся, а проверка parentVersion обнаружит гонку и запустит слияние.
  const writeResult = await writeRemote(cfg, merged, writerId, staleDominated);
  // Если GitHub не создал новую ревизию (version не сменилась) — гонки нет.
  // history[1] на свежем gist может отсутствовать → parentVersion = null → проверка пропускается.
  const newRevision = writeResult.version !== null && writeResult.version !== remote.version;
  if (
    newRevision &&
    writeResult.parentVersion !== null &&
    writeResult.parentVersion !== remote.version
  ) {
    throw new SyncConflict('Обнаружена конкурентная запись в Gist: повторяем слияние');
  }

  return { merged, pushed: true, remoteVersion: writeResult.version ?? remote.version };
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

export async function syncNow(cfg: SyncConfig, opts: SyncOptions = {}): Promise<SyncResult> {
  const writerId = opts.writerId ?? deviceId();
  const maxAttempts = opts.maxAttempts ?? MAX_ATTEMPTS;
  const retryDelayMs = opts.retryDelayMs ?? 300;
  const nowMs = opts.nowMs ?? Date.now();
  const readLocal = opts.readLocal ?? (() => serial(() => loadState()));
  const applyMerged = opts.applyMerged ?? applyLocal;

  for (let n = 1; ; n++) {
    try {
      const local = await readLocal();
      if (!local) throw new Error('Локальная база пуста: открой приложение и дождись загрузки');
      const { merged, pushed, remoteVersion } = await attempt(cfg, local, writerId, nowMs);
      const pulled = await applyMerged(merged, remoteVersion);
      return { pushed, pulled };
    } catch (e: unknown) {
      if (n >= maxAttempts || !isRetryable(e)) throw e;
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * n));
      }
    }
  }
}
