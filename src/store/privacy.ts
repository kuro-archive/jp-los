import { touch } from './db';
import { nowIso } from '../domain/time';
import { normalizeState } from './schema';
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

const PRIVATE_DOC_COLS = new Set<string>([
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
]);

const PBKDF2_ITERATIONS = 120_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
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

/** Сериализует приватный профиль (открытый или зашифрованный AES-256-GCM при наличии парольной фразы). */
export async function serializePrivateProfile(
  state: AppState,
  passphrase?: string,
): Promise<string> {
  const plain = extractPrivateProfile(state);
  const cleanPass = passphrase?.trim() ?? '';
  if (cleanPass === '') {
    return JSON.stringify(plain, null, 2);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(cleanPass, salt, PBKDF2_ITERATIONS);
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
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    cipherB64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(encrypted, null, 2);
}

export function isEncryptedPrivateProfileText(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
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
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || parsed['kind'] !== 'jp-los-private-profile') {
    throw new Error('Это не файл приватного профиля Life OS');
  }

  let plainObj: Record<string, unknown>;
  if (parsed['encrypted'] === true) {
    const cleanPass = passphrase?.trim() ?? '';
    if (cleanPass === '') {
      throw new Error('Файл защищён паролем — введите парольную фразу для расшифровки');
    }
    const salt = base64ToBytes(String(parsed['saltB64'] ?? ''));
    const iv = base64ToBytes(String(parsed['ivB64'] ?? ''));
    const cipher = base64ToBytes(String(parsed['cipherB64'] ?? ''));
    const iterations = Number(parsed['iterations']) || PBKDF2_ITERATIONS;
    try {
      const key = await deriveAesKey(cleanPass, salt, iterations);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipher as BufferSource,
      );
      plainObj = JSON.parse(new TextDecoder().decode(plainBuf)) as Record<string, unknown>;
    } catch {
      throw new Error('Неверная парольная фраза или повреждённый зашифрованный профиль');
    }
  } else {
    plainObj = parsed;
  }

  const candidate = normalizeState(
    {
      ...current,
      accounts: plainObj['accounts'] ?? current.accounts,
      movements: plainObj['movements'] ?? current.movements,
      docs: {
        ...current.docs,
        ...((plainObj['docs'] as Record<string, unknown> | undefined) ?? {}),
      },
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
  const importedDocs = (plainObj['docs'] as Record<string, DocRecord> | undefined) ?? {};
  for (const id of Object.keys(importedDocs)) {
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
 * зануляет счета, помечает движения удалёнными (tombstone), очищает Паспорт легенды,
 * график долгов Т-Банка, CRM, заметки, быстрый блокнот и личные списки/карантин.
 * Учебные колоды (.NET 186 карт, 16 кейсов CR, Японский N5→N3, план этапов) сохраняются!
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
  const clearCols = new Set<string>([
    'debts',
    'crm',
    'notes',
    'wishes',
    'tasks',
    'codeReviewNotes',
  ]);

  for (const [id, rec] of Object.entries(docs)) {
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
    } else if (clearCols.has(rec.col) && !rec.del) {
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

  return {
    ...state,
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
