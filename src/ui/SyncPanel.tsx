import { useEffect, useState } from 'preact/hooks';
import type { AppState } from '../domain/types';
import { refreshSyncConfig, runSync, syncAgo, useSyncStatus } from '../sync/auto';
import { createGist, loadConfig, saveConfig, type SyncConfig } from '../sync/gist';
import { useClock } from './dash/hooks';

interface Props {
  state: AppState;
  onApplied: () => void;
  onNotify?: (msg: string) => void;
}

export function SyncPanel({ state, onApplied, onNotify }: Props) {
  const [cfg, setCfg] = useState<SyncConfig | null>(() => loadConfig());
  const [token, setToken] = useState('');
  const [gistId, setGistId] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const syncStatus = useSyncStatus();
  const nowMs = useClock(15_000);

  useEffect(() => {
    setCfg(loadConfig());
  }, [syncStatus.phase]);

  async function connect(): Promise<void> {
    const t = token.trim();
    if (!t) {
      setMsg('Вставь GitHub PAT (scope: gist)');
      return;
    }
    setBusy(true);
    try {
      const existing = gistId.trim();
      const id = existing || (await createGist(t, state));
      const next: SyncConfig = { token: t, gistId: id };
      saveConfig(next);
      refreshSyncConfig();
      setCfg(next);
      setToken('');
      setGistId('');
      if (existing) {
        const r = await runSync();
        onApplied();
        setMsg(
          r?.pulled
            ? `Подключено и синхронизировано (принято записей: ${r.pulled}).`
            : 'Подключено и синхронизировано.',
        );
      } else {
        setMsg(`Создан приватный Gist ${id}. Сохрани ID для второго устройства.`);
      }
    } catch (e: unknown) {
      setMsg(`Не подключилось: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function run(): Promise<void> {
    if (!cfg || busy) return;
    setBusy(true);
    try {
      const r = await runSync();
      const text = r?.pushed
        ? `Синхронизировано: отправлено${r.pulled > 0 ? `, принято ${r.pulled}` : ''}`
        : r && r.pulled > 0
          ? `Синхронизировано: принято ${r.pulled} зап.`
          : 'Синхронизировано, актуально';
      setMsg(text);
      onNotify?.(text);
      onApplied();
    } catch (e: unknown) {
      setMsg(`Синк не прошёл: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  function forget(): void {
    saveConfig(null);
    refreshSyncConfig();
    setCfg(null);
    setMsg('Токен удалён с этого устройства. В GitHub его можно отозвать отдельно.');
  }

  return (
    <div class="d-sync-panel">
      {cfg ? (
        <div class="d-form d-form--col">
          <div class="d-sync-meta">
            <div>
              <span class="d-field__label">Gist ID (`jp-los-state.json`)</span>
              <code class="d-num d-sync-id">{cfg.gistId}</code>
            </div>
            <span class="d-sync-badge d-num">
              {syncStatus.phase === 'syncing'
                ? 'синхронизация…'
                : syncStatus.phase === 'pending'
                  ? 'ждёт отправки…'
                  : syncStatus.phase === 'error'
                    ? 'ошибка синка'
                    : `синк: ${syncAgo(syncStatus.lastAt, nowMs)}`}
            </span>
          </div>
          <div class="d-actions">
            <button
              type="button"
              class="d-btn d-btn--primary"
              disabled={busy || syncStatus.phase === 'syncing'}
              onClick={() => void run()}
            >
              Синхронизировать
            </button>
            <button type="button" class="d-btn" disabled={busy} onClick={forget}>
              Отключить Gist
            </button>
          </div>
        </div>
      ) : (
        <div class="d-form d-form--col">
          <label class="d-field">
            <span class="d-field__label">Токен GitHub (PAT classic, только scope `gist`)</span>
            <input
              class="d-input d-num"
              type="password"
              autoComplete="off"
              placeholder="ghp_..."
              value={token}
              onInput={(e) => setToken(e.currentTarget.value)}
            />
          </label>
          <label class="d-field">
            <span class="d-field__label">ID существующего Gist (пусто — создать новый)</span>
            <input
              class="d-input d-num"
              type="text"
              placeholder="Например: a1b2c3d4e5f6..."
              value={gistId}
              onInput={(e) => setGistId(e.currentTarget.value)}
            />
          </label>
          <button
            type="button"
            class="d-btn d-btn--plus"
            disabled={busy}
            onClick={() => void connect()}
          >
            Подключить Gist-синк
          </button>
        </div>
      )}
      {syncStatus.phase === 'error' && syncStatus.message ? (
        <p class="d-error" role="alert">
          {syncStatus.message}
        </p>
      ) : null}
      {msg ? (
        <p class="d-empty" role="status">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
