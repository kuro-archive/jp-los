import { touch } from './db';
import { nowIso } from '../domain/time';
import { MAX_IMPORT_BYTES, normalizeState, parseJsonWithLimit } from './schema';
import { cmpStr } from '../sync/canonical';
import type { Account, AppState, DocRecord, Movement } from '../domain/types';
import type { LegendPassport } from '../data/career';

export const PUBLIC_SANITIZED_LEGEND: LegendPassport = {
  arch: 'Скрыто в публичном профиле. Загрузите приватный профиль (.json) в «Настройки → Резервная копия», чтобы восстановить полную легенду.',
  inc: 'Скрыто в публичном профиле.',
  cicd: 'Скрыто в публичном профиле.',
  load: 'Скрыто в публичном профиле.',
  trick: 'Скрыто в публичном профиле.',
};

export interface PlainPrivateProfile {
  readonly kind: 'jp-los-private-profile';
  readonly version: 1;
  readonly exportedAt: string;
  readonly encrypted: false;
  readonly accounts: Readonly<Record<string, Account>>;
  readonly movements: Readonly<Record<string, Movement>>;
  readonly docs: Readonly<Record<string, DocRecord>>;
}

export interface EncryptedPrivateProfile {
  readonly kind: 'jp-los-private-profile';
  readonly version: 1;
  readonly exportedAt: string;
  readonly encrypted: true;
  readonly kdf: 'PBKDF2-SHA256';
  readonly iterations: number;
  readonly saltB64: string;
  readonly ivB64: string;
  readonly cipherB64: string;
}

export type PrivateProfileFile = PlainPrivateProfile | EncryptedPrivateProfile;

/** Единый список приватных коллекций для экспорта профиля и публичной очистки. */
export const PRIVATE_DOC_COLS: ReadonlySet<string> = new Set<string>([
  'legend',
  'debts',
  'crm',
  'inbox',
  'notes',
  'wishes',
  'lists',
  'tasks',
  'study',
  'studySubjects',
  'codeReviewNotes',
  'mentorHistory',
  'mentorMemories',
]);

/** OWASP PBKDF2-HMAC-SHA256 рекомендация для новых зашифрованных профилей. */
export const PBKDF2_ITERATIONS = 600_000;
/** Допустимый диапазон итераций при импорте (сохраняет совместимость со старыми 120k-файлами, защищает от DoS). */
export const MIN_IMPORT_PBKDF2_ITERATIONS = 100_000;
export const MAX_IMPORT_PBKDF2_ITERATIONS = 2_000_000;

const EXPECTED_SALT_BYTES = 16;
const EXPECTED_IV_BYTES = 12;
const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function strictBase64ToBytes(raw: unknown, label: string, maxDecodedBytes: number): Uint8Array {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length % 4 !== 0 || !STRICT_BASE64_RE.test(raw)) {
    throw new Error(`Повреждённый Base64 в поле ${label}`);
  }
  const padding = raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0;
  const estimatedBytes = (raw.length * 3) / 4 - padding;
  if (estimatedBytes > maxDecodedBytes) {
    throw new Error(`Превышен допустимый размер поля ${label}`);
  }
  let binary: string;
  try {
    binary = atob(raw);
  } catch {
    throw new Error(`Повреждённый Base64 в поле ${label}`);
  }
  if (binary.length > maxDecodedBytes) {
    throw new Error(`Превышен допустимый размер поля ${label}`);
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Извлекает чувствительные разделы из полного AppState в отдельный приватный профиль. */
export function extractPrivateProfile(state: AppState): PlainPrivateProfile {
  const docs: Record<string, DocRecord> = {};
  for (const [id, rec] of Object.entries(state.docs)) {
    if (PRIVATE_DOC_COLS.has(rec.col)) {
      docs[id] = rec;
    }
  }
  return {
    kind: 'jp-los-private-profile',
    version: 1,
    exportedAt: nowIso(),
    encrypted: false,
    accounts: { ...state.accounts },
    movements: { ...state.movements },
    docs,
  };
}

/**
 * Сериализует приватный профиль (открытый или зашифрованный AES-256-GCM при наличии парольной фразы).
 * Парольная фраза используется ровно как введена (без trim).
 */
export async function serializePrivateProfile(
  state: AppState,
  passphrase?: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<string> {
  const plain = extractPrivateProfile(state);
  const pass = passphrase ?? '';
  if (pass === '') {
    return JSON.stringify(plain, null, 2);
  }
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < MIN_IMPORT_PBKDF2_ITERATIONS ||
    iterations > MAX_IMPORT_PBKDF2_ITERATIONS
  ) {
    throw new Error(
      `Количество итераций KDF должно быть в диапазоне ${MIN_IMPORT_PBKDF2_ITERATIONS}..${MAX_IMPORT_PBKDF2_ITERATIONS}`,
    );
  }
  const salt = crypto.getRandomValues(new Uint8Array(EXPECTED_SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(EXPECTED_IV_BYTES));
  const key = await deriveAesKey(pass, salt, iterations);
  const payload = new TextEncoder().encode(JSON.stringify(plain));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    payload as BufferSource,
  );
  const encrypted: EncryptedPrivateProfile = {
    kind: 'jp-los-private-profile',
    version: 1,
    exportedAt: plain.exportedAt,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    cipherB64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(encrypted, null, 2);
}

export function isEncryptedPrivateProfileText(rawText: string): boolean {
  try {
    const parsed = parseJsonWithLimit(rawText, 'Приватный профиль') as Record<string, unknown>;
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed['kind'] === 'jp-los-private-profile' &&
      parsed['encrypted'] === true
    );
  } catch {
    return false;
  }
}

/** Дешифрует (если нужно) и применяет приватный профиль поверх текущего состояния с инкрементом ревизий. */
export async function applyPrivateProfileToState(
  current: AppState,
  rawText: string,
  passphrase?: string,
  by = 'private-import',
): Promise<AppState> {
  const parsedRaw = parseJsonWithLimit(rawText, 'Приватный профиль');
  if (
    !parsedRaw ||
    typeof parsedRaw !== 'object' ||
    Array.isArray(parsedRaw) ||
    (parsedRaw as Record<string, unknown>)['kind'] !== 'jp-los-private-profile'
  ) {
    throw new Error('Это не файл приватного профиля Life OS');
  }
  const parsed = parsedRaw as Record<string, unknown>;
  if (parsed['version'] !== 1) {
    throw new Error(`Неподдерживаемая версия приватного профиля: ${String(parsed['version'])}`);
  }

  let plainObj: Record<string, unknown>;
  if (parsed['encrypted'] === true) {
    const pass = passphrase ?? '';
    if (pass === '') {
      throw new Error('Файл защищён паролем — введите парольную фразу для расшифровки');
    }
    if (parsed['kdf'] !== 'PBKDF2-SHA256') {
      throw new Error(`Неподдерживаемый алгоритм KDF: ${String(parsed['kdf'])}`);
    }
    const iterations = parsed['iterations'];
    if (
      typeof iterations !== 'number' ||
      !Number.isSafeInteger(iterations) ||
      iterations < MIN_IMPORT_PBKDF2_ITERATIONS ||
      iterations > MAX_IMPORT_PBKDF2_ITERATIONS
    ) {
      throw new Error(
        `Недопустимое число итераций KDF (${String(iterations)}): разрешено ${MIN_IMPORT_PBKDF2_ITERATIONS}..${MAX_IMPORT_PBKDF2_ITERATIONS}`,
      );
    }
    const salt = strictBase64ToBytes(parsed['saltB64'], 'saltB64', EXPECTED_SALT_BYTES);
    if (salt.length !== EXPECTED_SALT_BYTES) {
      throw new Error(`Неверная длина соли: ожидалось ${EXPECTED_SALT_BYTES} байт`);
    }
    const iv = strictBase64ToBytes(parsed['ivB64'], 'ivB64', EXPECTED_IV_BYTES);
    if (iv.length !== EXPECTED_IV_BYTES) {
      throw new Error(`Неверная длина IV: ожидалось ${EXPECTED_IV_BYTES} байт`);
    }
    const cipher = strictBase64ToBytes(parsed['cipherB64'], 'cipherB64', MAX_IMPORT_BYTES);
    if (cipher.length < 16) {
      throw new Error('Повреждённый шифротекст приватного профиля');
    }

    try {
      const key = await deriveAesKey(pass, salt, iterations);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipher as BufferSource,
      );
      const decodedText = new TextDecoder().decode(plainBuf);
      const decoded = parseJsonWithLimit(decodedText, 'Расшифрованный профиль');
      if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
        throw new Error('Некорректный формат расшифрованного профиля');
      }
      plainObj = decoded as Record<string, unknown>;
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('размер файла')) throw e;
      throw new Error('Неверная парольная фраза или повреждённый зашифрованный профиль');
    }
  } else if (parsed['encrypted'] === false) {
    plainObj = parsed;
  } else {
    throw new Error('Некорректный флаг encrypted в приватном профиле');
  }

  const rawImportedDocs = plainObj['docs'];
  if (
    rawImportedDocs !== undefined &&
    (typeof rawImportedDocs !== 'object' || rawImportedDocs === null || Array.isArray(rawImportedDocs))
  ) {
    throw new Error('Некорректный раздел docs в приватном профиле');
  }
  const mergedRawDocs: Record<string, unknown> = { ...current.docs };
  if (rawImportedDocs) {
    for (const [k, v] of Object.entries(rawImportedDocs as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        throw new Error(`Недопустимый ключ документа "${k}" в приватном профиле`);
      }
      mergedRawDocs[k] = v;
    }
  }

  const candidate = normalizeState(
    {
      ...current,
      accounts: plainObj['accounts'] ?? current.accounts,
      movements: plainObj['movements'] ?? current.movements,
      docs: mergedRawDocs,
    },
    'Приватный профиль',
  );

  const now = nowIso();
  const nextAccounts: Record<string, Account> = { ...current.accounts };
  for (const [id, acc] of Object.entries(candidate.accounts)) {
    const prev = current.accounts[id];
    const nextV = Math.max(prev?.v ?? 0, acc.v) + 1;
    nextAccounts[id] = { ...acc, v: nextV, u: now, by, del: false };
  }

  const nextMovements: Record<string, Movement> = { ...current.movements };
  for (const [id, mov] of Object.entries(candidate.movements)) {
    const prev = current.movements[id];
    const nextV = Math.max(prev?.v ?? 0, mov.v) + 1;
    nextMovements[id] = { ...mov, v: nextV, u: now, by };
  }

  const nextDocs: Record<string, DocRecord> = { ...current.docs };
  const importedDocIds = rawImportedDocs ? Object.keys(rawImportedDocs as Record<string, unknown>) : [];
  for (const id of importedDocIds) {
    const validDoc = candidate.docs[id];
    if (!validDoc) continue;
    const prev = current.docs[id];
    const nextV = Math.max(prev?.v ?? 0, validDoc.v) + 1;
    nextDocs[id] = { ...validDoc, v: nextV, u: now, by };
  }

  return {
    ...current,
    accounts: nextAccounts,
    movements: nextMovements,
    docs: nextDocs,
  };
}

/**
 * Очищает чувствительные персональные данные для публичного / демо-режима:
 * - зануляет счета и помечает движения удалёнными (tombstone с v+1);
 * - очищает все коллекции из PRIVATE_DOC_COLS (legend → заглушка, inbox → '', остальные → tombstone с v+1);
 * - выставляет переносимый порог `meta.eventsClearedAt` и очищает журнал `events`, чтобы
 *   облачные события до очистки не восстанавливались при следующем Gist-синке.
 * Учебные колоды (.NET, кейсы CR, Японский N5→N3, мастер-план) сохраняются.
 */
export function sanitizeStateForPublic(state: AppState, by = 'sanitize'): AppState {
  const now = nowIso();

  const accounts: Record<string, Account> = {};
  for (const [id, acc] of Object.entries(state.accounts)) {
    accounts[id] = {
      ...touch(acc, by),
      u: now,
      opening: 0,
      anchor: null,
    };
  }

  const movements: Record<string, Movement> = {};
  for (const [id, mov] of Object.entries(state.movements)) {
    movements[id] = mov.del ? mov : { ...touch(mov, by), u: now, del: true };
  }

  const docs: Record<string, DocRecord> = { ...state.docs };

  for (const [id, rec] of Object.entries(docs)) {
    if (!PRIVATE_DOC_COLS.has(rec.col)) continue;
    if (rec.col === 'legend') {
      docs[id] = {
        ...rec,
        data: PUBLIC_SANITIZED_LEGEND,
        del: false,
        v: rec.v + 1,
        u: now,
        by,
      };
    } else if (rec.col === 'inbox') {
      docs[id] = {
        ...rec,
        data: '',
        del: false,
        v: rec.v + 1,
        u: now,
        by,
      };
    } else if (!rec.del) {
      docs[id] = {
        ...rec,
        del: true,
        v: rec.v + 1,
        u: now,
        by,
      };
    }
  }

  if (!docs['legend:main']) {
    docs['legend:main'] = {
      id: 'legend:main',
      col: 'legend',
      o: 0,
      data: PUBLIC_SANITIZED_LEGEND,
      v: 1,
      u: now,
      by,
      del: false,
    };
  }

  // Переносимый порог очистки событий: не меньше now, предыдущего порога и времени всех текущих событий.
  let eventsClearedAt = now;
  if (state.meta.eventsClearedAt && cmpStr(state.meta.eventsClearedAt, eventsClearedAt) > 0) {
    eventsClearedAt = state.meta.eventsClearedAt;
  }
  for (const ev of Object.values(state.events)) {
    if (cmpStr(ev.t, eventsClearedAt) > 0) {
      eventsClearedAt = ev.t;
    }
  }
  const metaU = state.meta.u && cmpStr(state.meta.u, now) > 0 ? state.meta.u : now;

  return {
    ...state,
    meta: {
      ...state.meta,
      u: metaU,
      eventsClearedAt,
    },
    accounts,
    movements,
    events: {},
    docs,
  };
}

export function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
