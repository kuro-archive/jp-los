import { describe, expect, it } from 'vitest';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import { GLYPH_STROKES, getGlyphStrokeSpec } from '../../src/data/strokes';
import { evaluatePracticeStrokes } from '../../src/ui/dash/practiceEval';

declare const process: { cwd(): string };
interface Fs {
  readFileSync(p: string, enc: 'utf8'): string;
}
interface Path {
  join(...parts: string[]): string;
}
const fsModule = 'node:fs';
const pathModule = 'node:path';
const fs = (await import(/* @vite-ignore */ fsModule)) as Fs;
const path = (await import(/* @vite-ignore */ pathModule)) as Path;

const ROOT = process.cwd();
const readRepo = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

describe('Gate 2 регрессии: прописи (маскировка ряда каны по памяти и граничные случаи)', () => {
  it('KanaKanjiPractice.tsx маскирует currentItem.char внутри group и sublabel в режиме «По памяти» (без утечки あ в あ-行)', () => {
    const rowHeadKana = [...HIRAGANA_SEED, ...KATAKANA_SEED].filter((k) => k.row.includes(k.char));
    expect(rowHeadKana.length).toBe(30);

    const practiceTsx = readRepo('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');
    expect(
      practiceTsx.includes('>{currentItem.group}<'),
      'currentItem.group должен маскироваться (напр. あ-行 → ＿-行) при isMemoryMasked',
    ).toBe(false);
    expect(
      practiceTsx.includes('{currentItem.sublabel}'),
      'currentItem.sublabel должен маскироваться (напр. a · あ-行 → a · ＿-行) при isMemoryMasked',
    ).toBe(false);
  });

  it('GLYPH_STROKES: все 330 знаков имеют ненулевую длину каждой черты (≥ 0.01) для корректной оценки направления', () => {
    for (const [ch, spec] of Object.entries(GLYPH_STROKES)) {
      spec.strokes.forEach((stroke, idx) => {
        let arc = 0;
        for (let i = 1; i < stroke.length; i++) {
          const [x0, y0] = stroke[i - 1]!;
          const [x1, y1] = stroke[i]!;
          arc += Math.hypot(x1 - x0, y1 - y0);
        }
        expect(arc, `${ch} stroke ${idx + 1}`).toBeGreaterThanOrEqual(0.01);
      });
    }
  });

  it('evaluatePracticeStrokes безопасно обрабатывает одиночные точки-тапы и пустой эталон без NaN', () => {
    const refOne = getGlyphStrokeSpec('一')!.strokes;
    const tap = evaluatePracticeStrokes([[{ x: 0.5, y: 0.5 }]], refOne);
    expect(Number.isFinite(tap.contourScore)).toBe(true);
    expect(tap.reversedStrokes).toEqual([]);

    const emptyRef = evaluatePracticeStrokes([[{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }]], []);
    expect(emptyRef.status).toBe('retry');
    expect(emptyRef.contourScore).toBe(0);
    expect(Number.isFinite(emptyRef.contourScore)).toBe(true);
  });
});
