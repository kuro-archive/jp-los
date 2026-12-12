import { describe, expect, it } from 'vitest';
import { CAREER_WHY_10 } from '../../src/data/career';
import { codeReviewCases } from '../../src/data/dotnet';
import { HIRAGANA_SEED, KATAKANA_SEED, type KanaEntry } from '../../src/data/kana';
import {
  countKanjiByLevel,
  KANJI_COUNTS,
  KANJI_SEED,
  type KanjiMark,
} from '../../src/data/kanji';
import { DEFAULT_CARDS } from '../../src/ui/dash/data';
import { buildInterviewSession } from '../../src/ui/dash/InterviewSim';
import { resolveCanvasInkColor } from '../../src/ui/dash/KanaKanjiPractice';
import { formatShiftCost } from '../../src/ui/dash/paceHint';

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

describe('Матрица кандзи N5 → N4 → N3', () => {
  it('содержит уникальные иероглифы всех трёх уровней с чтениями и примерами', () => {
    expect(KANJI_SEED.length).toBeGreaterThanOrEqual(183);
    const seen = new Set<string>();
    let n5 = 0;
    let n4 = 0;
    let n3 = 0;
    for (const k of KANJI_SEED) {
      expect(seen.has(k.char), `дубликат ${k.char}`).toBe(false);
      seen.add(k.char);
      expect(k.on.trim().length).toBeGreaterThan(0);
      expect(k.kun.trim().length).toBeGreaterThan(0);
      expect(k.meaning.trim().length).toBeGreaterThan(0);
      expect(k.example.trim().length).toBeGreaterThan(0);
      expect(k.example, `формат примера для ${k.char}: ${k.example}`).toMatch(
        /^\S+\s+\([^)]+\)\s+—\s+\S+/,
      );
      if (k.level === 'N5') n5++;
      else if (k.level === 'N4') n4++;
      else if (k.level === 'N3') n3++;
    }
    expect(n5).toBeGreaterThanOrEqual(103);
    expect(n5).toBeLessThanOrEqual(110);
    expect(n4).toBe(50);
    expect(n3).toBe(30);
    expect(KANJI_COUNTS).toEqual({
      total: KANJI_SEED.length,
      N5: n5,
      N4: n4,
      N3: n3,
    });
  });

  it('синхронно подсчитывает изученные кандзи по уровням в countKanjiByLevel', () => {
    const firstN5 = KANJI_SEED.find((k) => k.level === 'N5')!;
    const firstN4 = KANJI_SEED.find((k) => k.level === 'N4')!;
    const secondN4 = KANJI_SEED.filter((k) => k.level === 'N4')[1]!;
    const firstN3 = KANJI_SEED.find((k) => k.level === 'N3')!;
    const statusMap: Record<string, KanjiMark> = {
      [firstN5.char]: 'known',
      [firstN4.char]: 'known',
      [secondN4.char]: 'learning',
      [firstN3.char]: 'known',
    };
    const res = countKanjiByLevel(statusMap);
    expect(res.totalKnown).toBe(3);
    expect(res.byLevel.N5).toEqual({ known: 1, total: KANJI_COUNTS.N5 });
    expect(res.byLevel.N4).toEqual({ known: 1, total: KANJI_COUNTS.N4 });
    expect(res.byLevel.N3).toEqual({ known: 1, total: KANJI_COUNTS.N3 });
  });
});

describe('Азбуки для прописей (Хирагана и Катакана)', () => {
  const verifyScript = (entries: readonly KanaEntry[], expectedScript: 'hiragana' | 'katakana') => {
    const seen = new Set<string>();
    let basicCount = 0;
    let dakutenCount = 0;
    for (const item of entries) {
      expect(item.script).toBe(expectedScript);
      expect(seen.has(item.char), `дубликат ${item.char}`).toBe(false);
      seen.add(item.char);
      expect(item.romaji.trim().length).toBeGreaterThan(0);
      expect(item.row.trim().length).toBeGreaterThan(0);
      if (item.variant === 'dakuten') dakutenCount++;
      else basicCount++;
    }
    expect(basicCount).toBe(46);
    expect(dakutenCount).toBe(25);
    expect(entries.length).toBe(71);
  };

  it('содержит все 46 базовых знаков и 25 дакутэн/хандакутэн для хираганы и катаканы', () => {
    verifyScript(HIRAGANA_SEED, 'hiragana');
    verifyScript(KATAKANA_SEED, 'katakana');
  });
});

describe('Симулятор техсобеса (15 мин) и «Цена в сменах»', () => {
  it('собирает прогон 1 «Три почему» + 3 .NET карты + 1 Code Review с приоритетом невыполненных', () => {
    const netCards = DEFAULT_CARDS.filter((c) => c.deck === 'net');
    const session = buildInterviewSession(
      netCards,
      codeReviewCases,
      CAREER_WHY_10,
      ['why_01'],
      ['cr1'],
      () => 0,
    );
    expect(session).toHaveLength(5);
    expect(session[0]?.kind).toBe('why');
    if (session[0]?.kind === 'why') expect(session[0].item.id).not.toBe('why_01');
    expect(session[1]?.kind).toBe('card');
    expect(session[2]?.kind).toBe('card');
    expect(session[3]?.kind).toBe('card');
    expect(session[4]?.kind).toBe('cr');
    if (session[4]?.kind === 'cr') expect(session[4].cr.id).not.toBe('cr1');
  });

  it('корректно считает цену в рабочих сменах по среднему чеку смены', () => {
    expect(formatShiftCost(250_000, 500_000)).toBe('≈ 0,5 см.');
    expect(formatShiftCost(750_000, 500_000)).toBe('≈ 1,5 см.');
    expect(formatShiftCost(5_500_000, 500_000)).toBe('≈ 11 см.');
    expect(formatShiftCost(0, 500_000)).toBeNull();
    expect(formatShiftCost(100_000, 0)).toBeNull();
  });
});

describe('M3 Регрессия: прописи (тач, SVG-подложка, режим по памяти), JapaneseScreen и матовая палитра', () => {
  it('KanaKanjiPractice.tsx: non-passive touchstart/touchmove на canvas и тач-блокировка в screens.css', () => {
    const practiceTsx = readRepo('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');
    const screensCss = readRepo('src', 'ui', 'dash', 'screens.css');

    expect(practiceTsx).toContain("addEventListener('touchstart', preventTouchScroll, { passive: false })");
    expect(practiceTsx).toContain("addEventListener('touchmove', preventTouchScroll, { passive: false })");
    expect(practiceTsx).toContain('e.preventDefault()');

    const padBlock = screensCss.match(/\.d-practice-pad\s*\{[\s\S]*?\}/)?.[0] ?? '';
    const canvasBlock = screensCss.match(/\.d-practice-canvas\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(padBlock).toContain('touch-action: none');
    expect(padBlock).toContain('overscroll-behavior: contain');
    expect(canvasBlock).toContain('touch-action: none');
    expect(canvasBlock).toContain('overscroll-behavior: contain');
  });

  it('подложка пропорциональна холсту (container-type: inline-size, 72cqw) и SVG порядка черт настроен корректно', () => {
    const practiceTsx = readRepo('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');
    const screensCss = readRepo('src', 'ui', 'dash', 'screens.css');

    const padBlock = screensCss.match(/\.d-practice-pad\s*\{[\s\S]*?\}/)?.[0] ?? '';
    const guideBlock = screensCss.match(/\.d-practice-guide\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(padBlock).toContain('container-type: inline-size');
    expect(guideBlock).toContain('72cqw');

    expect(practiceTsx).toContain('class="d-practice-guide-svg"');
    expect(practiceTsx).toContain('viewBox="0 0 109 109"');
    expect(practiceTsx).toContain('d-practice-stencil-path');
    expect(practiceTsx).toContain('<marker');
    expect(practiceTsx).toContain('d-practice-guide-badge');
    expect(practiceTsx).toContain('idx === strokes.length && strokes.length < expectedStrokes');
    expect(practiceTsx).toContain('Показать порядок');
    expect(practiceTsx).toContain('strokeDashoffset');
  });

  it('режим «По памяти» маскирует знак и примеры до проверки и записывает попытку идемпотентно', () => {
    const practiceTsx = readRepo('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');

    expect(practiceTsx).toContain('По памяти');
    expect(practiceTsx).toContain("isMemoryMasked ? '?' : currentItem.char");
    expect(practiceTsx).toContain("rawExample.replaceAll(currentItem.char, '＿')");
    expect(practiceTsx).toContain('attemptRecordedRef');
    expect(practiceTsx).toContain('if (attemptRecordedRef.current) return;');
  });

  it('JapaneseScreen.tsx передаёт today в toggleJpStep, подключает practiceStats и рендерит .d-lock-reqs', () => {
    const jpScreen = readRepo('src', 'ui', 'dash', 'screens', 'JapaneseScreen.tsx');

    expect(jpScreen).toContain('toggleJpStep(set, currentStage.id, step.id, today)');
    expect(jpScreen).toContain('practiceStats={data.practiceStats}');
    expect(jpScreen).toContain('onRecordPractice=');
    expect(jpScreen).toContain('onToggleHard=');
    expect(jpScreen).toContain('class="d-lock-reqs"');
  });

  it('соблюдает матовую палитру без #000/#000000 и содержит стили .d-lock-reqs и .d-career-track-bar', () => {
    const practiceTsx = readRepo('src', 'ui', 'dash', 'KanaKanjiPractice.tsx');
    const screensCss = readRepo('src', 'ui', 'dash', 'screens.css');

    expect(resolveCanvasInkColor('#000')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('#000000')).toBe('#ede9e0');
    expect(resolveCanvasInkColor('rgb(0, 0, 0)')).toBe('#ede9e0');
    const practiceWithoutGuard = practiceTsx.replace(
      "lower === '#000' || lower === '#000000' || lower === 'rgb(0, 0, 0)'",
      '',
    );
    expect(practiceWithoutGuard).not.toMatch(/#000(?:000)?\b/i);

    const cssWithoutMask = screensCss
      .split('\n')
      .filter((line) => !line.includes('mask-image:'))
      .join('\n');
    expect(cssWithoutMask).not.toMatch(/#000(?:000)?\b/i);

    expect(screensCss).toContain('.d-lock-reqs');
    expect(screensCss).toContain('.d-career-track-bar');

    const homeCss = readRepo('src', 'ui', 'dash', 'dashboard-home.css');
    const mobileIdx = homeCss.indexOf('@media (max-width: 768px)');
    expect(mobileIdx).toBeGreaterThan(-1);
    const mobileBlock = homeCss.slice(mobileIdx);
    expect(mobileBlock).toContain('.d-main .air { order: 1; width: 100%; }');
  });
});
