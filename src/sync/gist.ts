import type { AppState } from '../domain/types';
import { normalizeState, parseJsonWithLimit } from '../store/schema';
import { mergeStates } from './merge';

const API = 'https://api.github.com';
export const GIST_FILE = 'jp-los-state.json';
const DEVICE_FILE_PREFIX = 'jp-los-dev-';
const DEVICE_FILE_SUFFIX = '.json';
const DEVICE_FILE_RE = /^jp-los-dev-[a-zA-Z0-9_-]{1,64}\.json$/;
const CONFIG_KEY = 'jp-los.sync';

export interface SyncConfig {
  token: string;
  gistId: string;
  /** Если true, токен хранится только в sessionStorage (до закрытия вкладки). */
  ephemeral?: boolean;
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
  history?: { version: string }[];
  files: Record<string, GistFile | null>;
}

export interface RemoteSnapshot {
  version: string;
  /** Слитое состояние всех файлов в gist (jp-los-state.json + jp-los-dev-*.json). */
  state: AppState | null;
  /** Состояние общего head-файла jp-los-state.json. */
  headState: AppState | null;
  /** Состояние собственного файла устройства jp-los-dev-<id>.json. */
  ownDeviceState: AppState | null;
  /** Файлы других устройств (имя → состояние) — для сборки мусора. */
  otherDeviceStates: Record<string, AppState>;
}

export interface WriteRemoteResult {
  version: string | null;
  parentVersion: string | null;
}

/** Безопасное имя файла устройства внутри Gist для бесконфликтной конкурентной записи. */
export function deviceFileName(writerId: string): string {
  const safe = writerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
  return `${DEVICE_FILE_PREFIX}${safe}${DEVICE_FILE_SUFFIX}`;
}

export function isDeviceFileName(filename: string): boolean {
  return DEVICE_FILE_RE.test(filename);
}

function readConfigFrom(storage: Storage, ephemeral: boolean): SyncConfig | null {
  let raw: string | null;
  try {
    raw = storage.getItem(CONFIG_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<SyncConfig>;
    if (typeof c.token === 'string' && typeof c.gistId === 'string' && c.token && c.gistId) {
      return { token: c.token, gistId: c.gistId, ephemeral };
    }
  } catch {
    // битая запись: считаем, что конфига нет
  }
  return null;
}

/**
 * Читает конфиг Gist-синка: приоритет у sessionStorage (сессионный режим),
 * затем localStorage (постоянный режим). В репозиторий, gist и копии токен не попадает.
 */
export function loadConfig(): SyncConfig | null {
  if (typeof sessionStorage !== 'undefined') {
    const sess = readConfigFrom(sessionStorage, true);
    if (sess) return sess;
  }
  if (typeof localStorage !== 'undefined') {
    return readConfigFrom(localStorage, false);
  }
  return null;
}

export function saveConfig(c: SyncConfig | null): void {
  const payload = c ? JSON.stringify({ token: c.token, gistId: c.gistId }) : null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (c && c.ephemeral) sessionStorage.setItem(CONFIG_KEY, payload!);
      else sessionStorage.removeItem(CONFIG_KEY);
    }
  } catch {
    // хранилище недоступно
  }
  try {
    if (typeof localStorage !== 'undefined') {
      if (c && !c.ephemeral) localStorage.setItem(CONFIG_KEY, payload!);
      else localStorage.removeItem(CONFIG_KEY);
    }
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

function parseState(text: string, source = 'Gist'): AppState {
  return normalizeState(parseJsonWithLimit(text, source), source);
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
export async function createGist(token: string, state: AppState, writerId?: string): Promise<string> {
  const serialized = JSON.stringify(state);
  const files: Record<string, { content: string }> = {
    [GIST_FILE]: { content: serialized },
  };
  if (writerId) {
    files[deviceFileName(writerId)] = { content: serialized };
  }
  const res = await request(`${API}/gists`, {
    method: 'POST',
    headers: headers(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      description: 'Life OS: состояние (приватный)',
      public: false,
      files,
    }),
  });
  const body = (await res.json()) as GistBody;
  return body.id;
}

/**
 * Читает текущее состояние и версию gist (history[0].version).
 * Объединяет общий head-файл (`jp-los-state.json`) и все файлы устройств (`jp-los-dev-*.json`),
 * чтобы конкурентные записи разных клиентов никогда не затирали друг друга.
 */
export async function fetchRemote(cfg: SyncConfig, writerId?: string): Promise<RemoteSnapshot> {
  const res = await request(`${API}/gists/${cfg.gistId}`, { headers: headers(cfg.token) });
  const gist = (await res.json()) as GistBody;
  const version = gist.history?.[0]?.version;
  if (!version) throw new Error('У gist нет истории версий');

  const ownFile = writerId ? deviceFileName(writerId) : null;
  let headState: AppState | null = null;
  let ownDeviceState: AppState | null = null;
  let merged: AppState | null = null;
  const otherDeviceStates: Record<string, AppState> = {};

  const filenames = Object.keys(gist.files).sort();
  for (const name of filenames) {
    if (name !== GIST_FILE && !isDeviceFileName(name)) continue;
    const file = gist.files[name];
    if (!file) continue;
    const text = await readFile(file, cfg.token);
    if (!text.trim()) continue;
    const parsed = parseState(text, `Gist (${name})`);
    if (name === GIST_FILE) headState = parsed;
    if (ownFile !== null && name === ownFile) ownDeviceState = parsed;
    else if (name !== GIST_FILE) otherDeviceStates[name] = parsed;
    merged = merged ? mergeStates(merged, parsed) : parsed;
  }

  return { version, state: merged, headState, ownDeviceState, otherDeviceStates };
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

/**
 * Пишет снимок в файл устройства (`jp-los-dev-<writerId>.json`) и обновляет общий head (`jp-los-state.json`).
 * Возвращает новую версию и версию родителя (history[1].version) из ответа PATCH для обнаружения гонки.
 */
export async function writeRemote(
  cfg: SyncConfig,
  state: AppState,
  writerId?: string,
  deleteFiles: readonly string[] = [],
): Promise<WriteRemoteResult> {
  const serialized = JSON.stringify(state);
  const files: Record<string, { content: string } | null> = {
    [GIST_FILE]: { content: serialized },
  };
  if (writerId) {
    files[deviceFileName(writerId)] = { content: serialized };
  }
  // null удаляет файл в Gist API. Удаляем только файлы устройств, никогда head/свой файл.
  for (const name of deleteFiles) {
    if (isDeviceFileName(name) && !(name in files)) files[name] = null;
  }
  const res = await request(`${API}/gists/${cfg.gistId}`, {
    method: 'PATCH',
    headers: headers(cfg.token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ files }),
  });
  let body: Partial<GistBody> | null = null;
  try {
    body = (await res.json()) as Partial<GistBody>;
  } catch {
    body = null;
  }
  return {
    version: body?.history?.[0]?.version ?? null,
    parentVersion: body?.history?.[1]?.version ?? null,
  };
}
