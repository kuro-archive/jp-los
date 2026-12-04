import { SCHEMA_VERSION, type AppState, type DocRecord } from '../domain/types';

/* Приведение снимка состояния (из gist, из файла копии) к текущей схеме.
 * Схема 1 содержала только деньги: её дополняем пустым docs, ничего не теряя. */

const SECTIONS = ['meta', 'items', 'containers', 'rules', 'accounts', 'movements', 'events'] as const;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function isDoc(v: unknown): v is DocRecord {
  return (
    isObj(v) &&
    typeof v['id'] === 'string' &&
    typeof v['col'] === 'string' &&
    typeof v['v'] === 'number' &&
    typeof v['u'] === 'string' &&
    typeof v['del'] === 'boolean' &&
    'data' in v
  );
}

export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaError';
  }
}

/** true, если объект похож на снимок Life OS (любой поддерживаемой версии). */
export function looksLikeLifeState(data: unknown): boolean {
  return isObj(data) && typeof data['schemaVersion'] === 'number' && SECTIONS.every((k) => k in data);
}

export function normalizeState(data: unknown, source: string): AppState {
  if (!isObj(data)) throw new SchemaError(`${source}: это не снимок Life OS`);
  const version = data['schemaVersion'];
  if (typeof version !== 'number') throw new SchemaError(`${source}: нет версии схемы`);
  if (version > SCHEMA_VERSION) {
    throw new SchemaError(
      `${source}: версия схемы ${version}, приложение понимает до ${SCHEMA_VERSION}. Обнови приложение.`,
    );
  }
  for (const key of SECTIONS) {
    if (!isObj(data[key])) throw new SchemaError(`${source}: нет раздела ${key}`);
  }

  const docs: Record<string, DocRecord> = {};
  const rawDocs = data['docs'];
  if (isObj(rawDocs)) {
    for (const [id, doc] of Object.entries(rawDocs)) {
      if (!isDoc(doc)) continue;
      docs[id] = { ...doc, o: typeof doc.o === 'number' ? doc.o : 0 };
    }
  }

  const state = data as unknown as AppState;
  return { ...state, schemaVersion: SCHEMA_VERSION, docs };
}
