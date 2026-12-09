import { describe, expect, it } from 'vitest';
import { parseBackup } from '../../src/store/actions';
import { mergeStates } from '../../src/sync/merge';
import { fingerprint } from '../../src/sync/sync';
import { readUiData } from '../../src/ui/dash/data';

// node-типы в проекте не подключены: минимальные объявления для node-окружения vitest.
declare const process: { env: Record<string, string | undefined> };
interface Fs {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc: 'utf8'): string;
}
const fsModule = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsModule)) as Fs;

// Локальная проверка реальных бэкапов: пути в REAL_BACKUPS (через ;). В CI тест пропускается.
const paths = (process.env['REAL_BACKUPS'] ?? '').split(';').filter((p) => p !== '' && fs.existsSync(p));

describe.skipIf(paths.length === 0)('Реальные бэкапы проходят новую схему без потерь', () => {
  for (const p of paths) {
    it(p, () => {
      const text = fs.readFileSync(p, 'utf8');
      const raw = JSON.parse(text) as Record<string, Record<string, unknown>>;
      const s = parseBackup(text);
      for (const k of ['accounts', 'movements', 'events', 'docs', 'items', 'containers', 'rules']) {
        expect(Object.keys((s as unknown as Record<string, object>)[k]!).length, k).toBe(
          Object.keys(raw[k] ?? {}).length,
        );
      }
      readUiData(s);
      expect(fingerprint(mergeStates(s, s))).toBe(fingerprint(s));
    });
  }
});
