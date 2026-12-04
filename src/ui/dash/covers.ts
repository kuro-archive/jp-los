import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { CoverSlot, FolderCoverId, PosterSlot } from './model';
import { DEFAULT_COVERS, POSTER_BASE, photoUrl } from './photos';
import { coverAll, coverDelete, coverPut } from './store';

const MAX_BYTES = 25 * 1024 * 1024;

export interface CoversApi {
  readonly urlFor: (slot: CoverSlot) => string;
  readonly isCustom: (slot: CoverSlot) => boolean;
  /** null при успехе, иначе текст ошибки. */
  readonly upload: (slot: CoverSlot, file: File) => Promise<string | null>;
  readonly reset: (slot: CoverSlot) => Promise<void>;
}

/** Explicit posters win; otherwise preserve the section's own custom cover. */
export function resolveCoverUrl(slot: CoverSlot, urls: Readonly<Record<string, string>>): string {
  const base = slot.startsWith('folder_') ? POSTER_BASE[slot as PosterSlot] : undefined;
  return urls[slot] ?? (base ? urls[base] : undefined) ?? photoUrl(DEFAULT_COVERS[slot]);
}

export function useCovers(): CoversApi {
  const [urls, setUrls] = useState<Readonly<Record<string, string>>>({});
  const live = useRef<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    coverAll()
      .then((entries) => {
        if (!alive) return;
        const next: Record<string, string> = {};
        for (const [slot, blob] of entries) next[slot] = URL.createObjectURL(blob);
        live.current = next;
        setUrls(next);
      })
      .catch((error: unknown) => console.error('jp-los: обложки не прочитаны', error));
    return () => {
      alive = false;
      for (const url of Object.values(live.current)) URL.revokeObjectURL(url);
    };
  }, []);

  const urlFor = useCallback(
    (slot: CoverSlot): string => resolveCoverUrl(slot, urls),
    [urls],
  );

  const isCustom = useCallback((slot: CoverSlot): boolean => urls[slot] !== undefined, [urls]);

  const upload = useCallback(async (slot: CoverSlot, file: File): Promise<string | null> => {
    if (!file.type.startsWith('image/')) return 'Нужен файл-картинка (JPG, PNG, WebP).';
    if (file.size > MAX_BYTES) return 'Файл больше 25 МБ.';
    // Store the original bytes, including full-resolution banners; never recompress or resize uploads.
    try {
      await coverPut(slot, file);
    } catch (error: unknown) {
      console.error('jp-los: обложка не сохранена', error);
      return 'Браузер не смог сохранить файл (возможно, нет места).';
    }
    const url = URL.createObjectURL(file);
    const previous = live.current[slot];
    if (previous !== undefined) URL.revokeObjectURL(previous);
    live.current = { ...live.current, [slot]: url };
    setUrls(live.current);
    return null;
  }, []);

  const reset = useCallback(async (slot: CoverSlot): Promise<void> => {
    await coverDelete(slot);
    const { [slot]: removed, ...rest } = live.current;
    if (removed !== undefined) URL.revokeObjectURL(removed);
    live.current = rest;
    setUrls(rest);
  }, []);

  return { urlFor, isCustom, upload, reset };
}
/** Local presentation preference only; it never removes the stored poster. */
const PLAIN_KEY = 'jp-los:folder-plain';
const PLAIN_EVENT = 'jp-los:folder-plain-changed';
const FOLDER_IDS: readonly FolderCoverId[] = ['home', 'finance', 'dotnet', 'japanese', 'projects', 'study', 'archive', 'settings'];
export function readPlainFolders(): readonly FolderCoverId[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PLAIN_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is FolderCoverId => typeof id === 'string' && FOLDER_IDS.includes(id as FolderCoverId)) : [];
  } catch { return []; }
}
export function setPlainFolder(id: FolderCoverId, plain: boolean): boolean {
  const next = new Set(readPlainFolders());
  if (plain) next.add(id); else next.delete(id);
  try {
    window.localStorage.setItem(PLAIN_KEY, JSON.stringify([...next]));
    window.dispatchEvent(new Event(PLAIN_EVENT));
    return true;
  } catch { return false; }
}
export function usePlainFolders(): readonly FolderCoverId[] {
  const [plain, setPlain] = useState<readonly FolderCoverId[]>(readPlainFolders);
  useEffect(() => {
    const refresh = (): void => setPlain(readPlainFolders());
    const onStorage = (event: StorageEvent): void => { if (event.key === PLAIN_KEY || event.key === null) refresh(); };
    window.addEventListener(PLAIN_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    refresh();
    return () => { window.removeEventListener(PLAIN_EVENT, refresh); window.removeEventListener('storage', onStorage); };
  }, []);
  return plain;
}
