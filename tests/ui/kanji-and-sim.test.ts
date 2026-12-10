import { describe, expect, it } from 'vitest';
import { KANJI_SEED } from '../../src/data/kanji';

describe('Матрица кандзи N5 → N4 → N3', () => {
  it('содержит уникальные иероглифы всех трёх уровней с чтениями и примерами', () => {
    expect(KANJI_SEED.length).toBeGreaterThanOrEqual(150);
    const seen = new Set<string>();
    let n5 = 0;
    let n4 = 0;
    let n3 = 0;
    for (const k of KANJI_SEED) {
      expect(seen.has(k.char), `дубликат ${k.char}`).toBe(false);
      seen.add(k.char);
      expect(k.meaning.trim().length).toBeGreaterThan(0);
      expect(k.example.trim().length).toBeGreaterThan(0);
      if (k.level === 'N5') n5++;
      else if (k.level === 'N4') n4++;
      else if (k.level === 'N3') n3++;
    }
    expect(n5).toBeGreaterThanOrEqual(70);
    expect(n4).toBeGreaterThanOrEqual(45);
    expect(n3).toBeGreaterThanOrEqual(25);
  });
});
