import type { AppState } from '../domain/types';
import { normalizeState } from '../store/schema';

const API = 'https://api.github.com';
export const GIST_FILE = 'jp-los-state.json';
const CONFIG_KEY = 'jp-los.sync';

export interface SyncConfig {
  token: string;
  gistId: string;
}

export class GistError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GistError';
  }
}

export class SyncConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncConflict';
  }
}

interface GistFile {
  content?: string | null;
  truncated?: boolean;
  raw_url: string;
  size?: number;
}

interface GistBody {
  id: string;
  history: { version: string }[];
  files: Record<string, GistFile | null>;
}

export interface RemoteSnapshot {
  version: string;
  state: AppState | null;
}

/** Токен хранится только в localStorage этого браузера. В репозиторий, gist и копии не попадает. */
export function loadConfig(): SyncConfig | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CONFIG_KEY);
  } catch {
    // localStorage недоступен (приватный режим / политика безопасности) — работаем без синка
    return null;
  }
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<SyncConfig>;
    if (typeof c.token === 'string' && typeof c.gistId === 'string' && c.token && c.gistId) {
      return { token: c.token, gistId: c.gistId };
    }
  } catch {
    // битая запись: считаем, что конфига нет
  }
  return null;
}

export function saveConfig(c: SyncConfig | null): void {
  try {
    if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CONFIG_KEY);
  } catch {
    // хранилище недоступно — конфиг живёт только до перезагрузки
  }
}

function headers(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

/**
 * GitHub отдаёт GET /gists с Cache-Control: max-age=60. Без no-store браузер
 * может вернуть минутной давности ответ, и проверка версии перед PATCH станет бессмысленной.
 */
async function request(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new GistError(res.status, `GitHub ${res.status}: ${body.slice(0, 200)}`);
  }
  return res;
}

function parseState(text: string): AppState {
  return normalizeState(JSON.parse(text) as unknown, 'Gist');
}

/**
 * Файлы больше 1 МБ API отдаёт с truncated: true и без полного content.
 * raw_url приватного gist содержит sha ревизии и открывается без токена; простой GET
 * не требует CORS-preflight. Если вдруг не открылся, пробуем ещё раз с токеном.
 */
async function readFile(file: GistFile, token: string): Promise<string> {
  if (!file.truncated && typeof file.content === 'string') return file.content;
  try {
    return await (await request(file.raw_url, {})).text();
  } catch {
    return (await request(file.raw_url, { headers: { Authorization: `Bearer ${token}` } })).text();
  }
}

/** Создаёт приватный gist с текущим состоянием. Возвращает его id. */
export async function createGist(token: string, state: AppState): Promise<string> {
  const res = await request(`${API}/gists`, {
    method: 'POST',
    headers: headers(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      description: 'Life OS: состояние (приватный)',
      public: false,
      files: { [GIST_FILE]: { content: JSON.stringify(state) } },
    }),
  });
  const body = (await res.json()) as GistBody;
  return body.id;
}

/** Читает текущее состояние и версию gist (history[0].version). */
export async function fetchRemote(cfg: SyncConfig): Promise<RemoteSnapshot> {
  const res = await request(`${API}/gists/${cfg.gistId}`, { headers: headers(cfg.token) });
  const gist = (await res.json()) as GistBody;
  const version = gist.history[0]?.version;
  if (!version) throw new Error('У gist нет истории версий');

  const file = gist.files[GIST_FILE];
  if (!file) return { version, state: null };

  const text = await readFile(file, cfg.token);
  return { version, state: text.trim() ? parseState(text) : null };
}

/**
 * Версия последней ревизии gist прямо перед записью. Список коммитов gist — это тот же
 * history, отсортированный от новых к старым, но без содержимого файлов: запрос лёгкий.
 */
export async function currentVersion(cfg: SyncConfig): Promise<string> {
  const res = await request(`${API}/gists/${cfg.gistId}/commits?per_page=1`, {
    headers: headers(cfg.token),
  });
  const history = (await res.json()) as { version: string }[];
  const v = history[0]?.version;
  if (!v) throw new Error('Не удалось получить текущую версию gist');
  return v;
}

export async function writeRemote(cfg: SyncConfig, state: AppState): Promise<void> {
  await request(`${API}/gists/${cfg.gistId}`, {
    method: 'PATCH',
    headers: headers(cfg.token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(state) } } }),
  });
}