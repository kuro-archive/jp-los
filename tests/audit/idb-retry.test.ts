import { beforeEach, describe, expect, it, vi } from 'vitest';

const openDBMock = vi.fn();

vi.mock('idb', () => ({
  openDB: (...args: unknown[]) => openDBMock(...args),
}));

import { openLifeDb, resetLifeDbCache } from '../../src/store/db';
import { kvGet, resetUiDbCache } from '../../src/ui/dash/store';

beforeEach(() => {
  openDBMock.mockReset();
  resetLifeDbCache();
  resetUiDbCache();
});

describe('P3 — Сброс кэша Promise при ошибке открытия IndexedDB', () => {
  it('openLifeDb сбрасывает отклонённый промис и позволяет успешно повторить попытку', async () => {
    const fakeDb = { name: 'jp-los' };
    openDBMock.mockRejectedValueOnce(new Error('IDB temporarily blocked'));
    openDBMock.mockResolvedValueOnce(fakeDb);

    await expect(openLifeDb()).rejects.toThrow('IDB temporarily blocked');
    await expect(openLifeDb()).resolves.toBe(fakeDb);
    expect(openDBMock).toHaveBeenCalledTimes(2);
  });

  it('ui/dash/store сбрасывает отклонённый промис и успешно читает при повторном обращении', async () => {
    const fakeUiDb = {
      get: vi.fn().mockResolvedValue('ok-value'),
    };
    openDBMock.mockRejectedValueOnce(new Error('UI IDB open failed'));
    openDBMock.mockResolvedValueOnce(fakeUiDb);

    await expect(kvGet('theme')).rejects.toThrow('UI IDB open failed');
    await expect(kvGet('theme')).resolves.toBe('ok-value');
    expect(openDBMock).toHaveBeenCalledTimes(2);
  });
});
