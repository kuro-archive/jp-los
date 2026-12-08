import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPlainFolders, resolveCoverUrl, setPlainFolder } from '../../src/ui/dash/covers';
import { DEFAULT_COVERS, POSTER_BASE, photoUrl } from '../../src/ui/dash/photos';

afterEach(() => vi.unstubAllGlobals());

describe('independent folder posters', () => {
  it('uses the poster first, then the custom section cover, then the default', () => {
    expect(resolveCoverUrl('folder_finance', { folder_finance: 'poster', finance: 'banner' })).toBe('poster');
    expect(resolveCoverUrl('folder_finance', { finance: 'banner' })).toBe('banner');
    expect(resolveCoverUrl('folder_finance', {})).toBe(photoUrl(DEFAULT_COVERS.finance));
    expect(resolveCoverUrl('finance', { folder_finance: 'poster', finance: 'banner' })).toBe('banner');
  });

  it('maps both special folders to their own section cover', () => {
    expect(POSTER_BASE.folder_home).toBe('banner');
    expect(POSTER_BASE.folder_settings).toBe('settings');
    expect(resolveCoverUrl('folder_home', { banner: 'home' })).toBe('home');
    expect(resolveCoverUrl('folder_settings', { settings: 'settings' })).toBe('settings');
    expect(resolveCoverUrl('settings', {})).toBe(photoUrl(DEFAULT_COVERS.settings));
  });
});

describe('local plain cardboard preferences', () => {
  it('persists multiple selections, notifies listeners and only clears the chosen preference', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
    const win = Object.assign(new EventTarget(), { localStorage: storage });
    const onChange = vi.fn();
    win.addEventListener('jp-los:folder-plain-changed', onChange);
    vi.stubGlobal('window', win);
    expect(setPlainFolder('home', true)).toBe(true);
    expect(setPlainFolder('settings', true)).toBe(true);
    expect(readPlainFolders()).toEqual(['home', 'settings']);
    expect(setPlainFolder('home', false)).toBe(true);
    expect(readPlainFolders()).toEqual(['settings']);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('ignores invalid persisted values and reports blocked storage', () => {
    const storage = { getItem: () => '["japanese", "invalid", 3]', setItem: () => { throw new Error('blocked'); } };
    vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: storage }));
    expect(readPlainFolders()).toEqual(['japanese']);
    expect(setPlainFolder('home', true)).toBe(false);
  });
});
