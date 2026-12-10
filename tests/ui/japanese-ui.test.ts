import { describe, expect, it } from 'vitest';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import { countKanjiByLevel, KANJI_COUNTS, KANJI_SEED } from '../../src/data/kanji';
import {
  getPracticePool,
  normalizeCanvasPoint,
  pickRandomPracticeChar,
  resolveCanvasInkColor,
  stepPracticeChar,
} from '../../src/ui/dash/KanaKanjiPractice';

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

function readRepoFile(...parts: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
}

describe('R3 — Хелперы прописей каны и кандзи (KanaKanjiPractice)', () => {
  it('формирует пул знаков для хираганы, катаканы (46 / 71) и кандзи по уровням', () => {
    const hBasic = getPracticePool({ script: 'hiragana', kanaShowDakuten: false, kanjiLevel: 'N5' });
    const hAll = getPracticePool({ script: 'hiragana', kanaShowDakuten: true, kanjiLevel: 'N5' });
    expect(hBasic).toHaveLength(46);
    expect(hAll).toHaveLength(HIRAGANA_SEED.length);

    const kBasic = getPracticePool({ script: 'katakana', kanaShowDakuten: false, kanjiLevel: 'N5' });
    const kAll = getPracticePool({ script: 'katakana', kanaShowDakuten: true, kanjiLevel: 'N5' });
    expect(kBasic).toHaveLength(46);
    expect(kAll).toHaveLength(KATAKANA_SEED.length);

    const jAll = getPracticePool({ script: 'kanji', kanaShowDakuten: false, kanjiLevel: 'ALL' });
    const jN5 = getPracticePool({ script: 'kanji', kanaShowDakuten: false, kanjiLevel: 'N5' });
    const jN4 = getPracticePool({ script: 'kanji', kanaShowDakuten: false, kanjiLevel: 'N4' });
    const jN3 = getPracticePool({ script: 'kanji', kanaShowDakuten: false, kanjiLevel: 'N3' });

    expect(jAll).toHaveLength(KANJI_COUNTS.total);
    expect(jN5).toHaveLength(KANJI_COUNTS.N5);
    expect(jN4).toHaveLength(KANJI_COUNTS.N4);
    expect(jN3).toHaveLength(KANJI_COUNTS.N3);
  });

  it('корректно переключает предыдущий/следующий/случайный знак с зацикливанием', () => {
    const pool = getPracticePool({ script: 'hiragana', kanaShowDakuten: false, kanjiLevel: 'N5' });
    const first = pool[0]!.char;
    const second = pool[1]!.char;
    const last = pool[pool.length - 1]!.char;

    expect(stepPracticeChar(pool, first, 1)).toBe(second);
    expect(stepPracticeChar(pool, first, -1)).toBe(last);
    expect(stepPracticeChar(pool, last, 1)).toBe(first);

    const rnd = pickRandomPracticeChar(pool, first, () => 0);
    expect(rnd).not.toBe(first);
    expect(pool.some((item) => item.char === rnd)).toBe(true);
  });

  it('нормализует координаты указателя в [0..1] и безопасно резолвит цвет туши для Canvas 2D', () => {
    const rect = { left: 100, top: 200, width: 300, height: 300 };
    expect(normalizeCanvasPoint(250, 350, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizeCanvasPoint(50, 100, rect)).toEqual({ x: 0, y: 0 });
    expect(normalizeCanvasPoint(500, 700, rect)).toEqual({ x: 1, y: 1 });

    expect(resolveCanvasInkColor('#ede9e0')).toBe('#ede9e0');
    expect(resolveCanvasInkColor(' #1f1d1a ')).toBe('#1f1d1a');
    expect(resolveCanvasInkColor('var(--text)')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('#000')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('#000000')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('rgb(0, 0, 0)')).toBe('#ede9e0');
  });
});

describe('R1 + R2 + R3 — Инварианты JapaneseScreen, KanjiMatrix и screens.css', () => {
  it('JapaneseScreen использует динамические счётчики KANJI_COUNTS/countKanjiByLevel вместо хардкода N5 110 · N3 650', () => {
    const src = readRepoFile('src', 'ui', 'dash', 'screens', 'JapaneseScreen.tsx');
    expect(src).not.toContain('N5 110');
    expect(src).not.toContain('N3 650');
    expect(src).toContain('KANJI_COUNTS');
    expect(src).toContain('countKanjiByLevel');

    const summary = countKanjiByLevel({});
    expect(summary.byLevel.N5.total).toBe(KANJI_COUNTS.N5);
    expect(summary.byLevel.N4.total).toBe(KANJI_COUNTS.N4);
    expect(summary.byLevel.N3.total).toBe(KANJI_COUNTS.N3);
    expect(KANJI_COUNTS.total).toBe(KANJI_SEED.length);
  });

  it('JapaneseScreen сохраняет 4 верхние вкладки, 2-колоночный .d-screen__grid в log/deck и режим Прописи 筆 в kanji', () => {
    const src = readRepoFile('src', 'ui', 'dash', 'screens', 'JapaneseScreen.tsx');
    expect(src).toContain("type JpTab = 'log' | 'deck' | 'kanji' | 'plan'");
    expect(src).toContain('class="d-screen__grid"');
    expect(src).toContain('class="d-card d-jp-log-card"');
    expect(src).toContain('class="d-form d-jp-add-form d-mt-12"');
    expect(src).toContain('Матрица кандзи');
    expect(src).toContain('Прописи 筆');
    expect(src).toContain('<KanaKanjiPractice');
    expect(src).toContain('onPracticeKanji=');
  });

  it('KanjiMatrix сохраняет пропсы, добавляет опциональный onPracticeKanji и синхронизирован с KANJI_COUNTS', () => {
    const src = readRepoFile('src', 'ui', 'dash', 'KanjiMatrix.tsx');
    expect(src).toContain('KANJI_COUNTS');
    expect(src).toContain('countKanjiByLevel');
    expect(src).toContain('onPracticeKanji?: (char: string) => void');
    expect(src).toContain('Прописать 筆');
  });

  it('KanaKanjiPractice резолвит цвет через getComputedStyle и изолирует активный pointerId с Pointer Events', () => {
    const src = readRepoFile('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');
    expect(src).toContain('getComputedStyle');
    expect(src).toContain("getPropertyValue('--text')");
    expect(src).not.toContain("strokeStyle = 'var(");
    expect(src).toContain('setPointerCapture');
    expect(src).toContain('onPointerDown');
    expect(src).toContain('onPointerMove');
    expect(src).toContain('onPointerUp');
    expect(src).toContain('onPointerCancel');
  });

  it('screens.css задаёт компактную ширину heatmap, мобильный перенос форм и touch-action: none для прописей без #000', () => {
    const css = readRepoFile('src', 'ui', 'dash', 'screens.css');
    expect(css).toContain('.d-jp-log-card .d-heatmap');
    expect(css).toContain('max-width: 560px');
    expect(css).toContain('.d-jp-add-form');
    expect(css).toContain('.d-practice-canvas');
    expect(css).toContain('touch-action: none');
    expect(css).toContain('user-select: none');

    const practiceStart = css.indexOf('/* ---------- Японский: компактный лог, форма колоды и прописи ---------- */');
    expect(practiceStart).toBeGreaterThan(-1);
    const practiceSlice = css.slice(practiceStart);
    expect(practiceSlice).not.toMatch(/#000\b|#000000\b/i);
  });
});
