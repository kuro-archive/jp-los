import { describe, expect, it } from 'vitest';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import { KANJI_SEED } from '../../src/data/kanji';
import { dotnetBlockGuides } from '../../src/data/dotnet-guides';
import {
  buildUnifiedToc,
  extractFirstH1,
  parseSections,
  searchUnified,
} from '../../src/ui/dash/BookReader';
import {
  getPracticePool,
  normalizeCanvasPoint,
  pickRandomPracticeChar,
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
const readRepo = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

describe('Gate 2 regression — R2/R3 кана, кандзи и граничные случаи прописей', () => {
  it('все кандзи N5 и N4 имеют пример вида "<слово с кандзи> (<чтение>) — <перевод>"', () => {
    for (const k of KANJI_SEED) {
      if (k.level === 'N5' || k.level === 'N4') {
        const word = k.example.split(' ')[0] ?? '';
        expect(word.includes(k.char), `${k.level} ${k.char}: ${k.example}`).toBe(true);
      }
    }
  });

  it('HIRAGANA_SEED и KATAKANA_SEED содержат точные канонические ромадзи для особых знаков', () => {
    const hMap = new Map(HIRAGANA_SEED.map((e) => [e.char, e.romaji]));
    const kMap = new Map(KATAKANA_SEED.map((e) => [e.char, e.romaji]));
    for (const [h, k, r] of [
      ['し', 'シ', 'shi'],
      ['ち', 'チ', 'chi'],
      ['つ', 'ツ', 'tsu'],
      ['ふ', 'フ', 'fu'],
      ['を', 'ヲ', 'wo'],
      ['ん', 'ン', 'n'],
      ['じ', 'ジ', 'ji'],
      ['ぢ', 'ヂ', 'ji'],
      ['づ', 'ヅ', 'zu'],
    ] as const) {
      expect(hMap.get(h), h).toBe(r);
      expect(kMap.get(k), k).toBe(r);
    }
  });

  it('KanaKanjiPractice хелперы безопасно обрабатывают пустой пул, одиночный пул, неизвестный знак и нулевой rect', () => {
    expect(stepPracticeChar([], 'あ', 1)).toBe('あ');
    expect(stepPracticeChar([], 'あ', -1)).toBe('あ');
    expect(pickRandomPracticeChar([], 'あ')).toBe('あ');

    const single = getPracticePool({ script: 'hiragana', kanaShowDakuten: false, kanjiLevel: 'N5' }).slice(0, 1);
    expect(stepPracticeChar(single, single[0]!.char, 1)).toBe(single[0]!.char);
    expect(pickRandomPracticeChar(single, single[0]!.char)).toBe(single[0]!.char);

    const pool = getPracticePool({ script: 'kanji', kanaShowDakuten: false, kanjiLevel: 'N5' });
    expect(stepPracticeChar(pool, 'UNKNOWN', 1)).toBe(pool[0]!.char);

    expect(normalizeCanvasPoint(50, 50, { left: 10, top: 10, width: 0, height: 0 })).toEqual({ x: 1, y: 1 });
  });
});

describe('Gate 2 regression — R5 все 9 учебников и 6 конспектов BookReader', () => {
  it('все 9 книг имеют H1, непустые разделы и уникальные ID в buildUnifiedToc', () => {
    for (let b = 1; b <= 9; b++) {
      const md = readRepo('src', 'content', 'books', `block${b}.md`);
      const h1 = extractFirstH1(md);
      expect(h1, `block${b} H1`).not.toBeNull();
      expect(h1?.line, `block${b} H1 line`).toBe(1);

      const sections = parseSections(md);
      expect(sections.length, `block${b} sections`).toBeGreaterThanOrEqual(10);

      const guide = dotnetBlockGuides[String(b)];
      const toc = buildUnifiedToc(guide, sections);
      const ids = toc.map((t) => t.id);
      expect(new Set(ids).size, `block${b} unique TOC IDs`).toBe(ids.length);

      expect(searchUnified(md, sections, guide, 'a')).toEqual({ items: [], total: 0 });
    }
  });
});
