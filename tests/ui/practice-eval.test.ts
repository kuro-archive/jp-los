import { describe, expect, it } from 'vitest';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import { KANJI_SEED } from '../../src/data/kanji';
import { getGlyphStrokeSpec, GLYPH_STROKES } from '../../src/data/strokes';
import { getSvgPathStart, sampleSvgPath } from '../../src/data/svgPathSampler';
import { isValidKnownDocData } from '../../src/store/docValidators';
import { seedState } from '../../src/store/seed';
import { defaultDebts } from '../../src/data/finance';
import { defaultPlanStages } from '../../src/data/plan';
import { computeUiDiff, DEFAULT_JP28_PROJECT, readUiData } from '../../src/ui/dash/data';
import type { PracticeItem, PracticeStroke } from '../../src/ui/dash/KanaKanjiPractice';
import {
  applyPracticeStat,
  buildRetryPool,
  evaluatePracticeStrokes,
  needsRetry,
  togglePracticeHardMap,
  type PracticeCharStat,
} from '../../src/ui/dash/practiceEval';
import { seedList } from '../../src/store/docs';

function toUserStrokes(char: string, dx = 0, dy = 0): PracticeStroke[] {
  const spec = getGlyphStrokeSpec(char);
  if (!spec) throw new Error(`Missing stroke spec for ${char}`);
  return spec.strokes.map((stroke) =>
    stroke.map(([x, y]) => ({
      x: Math.max(0, Math.min(1, x + dx)),
      y: Math.max(0, Math.min(1, y + dy)),
    })),
  );
}

describe('M2 База начертаний GLYPH_STROKES (330 знаков)', () => {
  it('покрывает 100% знаков HIRAGANA_SEED (71), KATAKANA_SEED (71) и KANJI_SEED (188) = 330 знаков', () => {
    const expectedChars = [
      ...HIRAGANA_SEED.map((e) => e.char),
      ...KATAKANA_SEED.map((e) => e.char),
      ...KANJI_SEED.map((e) => e.char),
    ];
    expect(expectedChars).toHaveLength(330);
    expect(new Set(expectedChars).size).toBe(330);
    expect(Object.keys(GLYPH_STROKES)).toHaveLength(330);

    for (const ch of expectedChars) {
      const spec = getGlyphStrokeSpec(ch);
      expect(spec, `missing ${ch}`).toBeDefined();
      expect(spec!.char).toBe(ch);
      expect(spec!.svgPaths.length, `svgPaths for ${ch}`).toBe(spec!.strokes.length);
      for (const d of spec!.svgPaths) {
        expect(/^[Mm]/.test(d.trim()), `svgPath start for ${ch}: ${d}`).toBe(true);
        expect(getSvgPathStart(d), `svgPath start coords for ${ch}`).not.toBeNull();
      }
      expect(spec!.strokes.length, `strokes for ${ch}`).toBeGreaterThanOrEqual(1);
      for (const stroke of spec!.strokes) {
        expect(stroke.length, `points in ${ch}`).toBeGreaterThanOrEqual(2);
        for (const [x, y] of stroke) {
          expect(Number.isFinite(x) && x >= 0 && x <= 1, `${ch} x=${x}`).toBe(true);
          expect(Number.isFinite(y) && y >= 0 && y <= 1, `${ch} y=${y}`).toBe(true);
        }
      }
    }
  });

  it('содержит непустые radical/radicalMeaning для каждого кандзи и example для каждой каны', () => {
    for (const k of KANJI_SEED) {
      const spec = getGlyphStrokeSpec(k.char)!;
      expect(spec.radical?.trim().length, `radical ${k.char}`).toBeGreaterThan(0);
      expect(spec.radicalMeaning?.trim().length, `radicalMeaning ${k.char}`).toBeGreaterThan(0);
    }
    for (const k of [...HIRAGANA_SEED, ...KATAKANA_SEED]) {
      const spec = getGlyphStrokeSpec(k.char)!;
      expect(spec.example?.trim().length, `example ${k.char}`).toBeGreaterThan(0);
    }
  });

  it('соблюдает количество черт для дакутэн (base + 2) и хандакутэн (base + 1)', () => {
    const pairs: readonly [string, string, number][] = [
      ['が', 'か', 2],
      ['じ', 'し', 2],
      ['だ', 'た', 2],
      ['ば', 'は', 2],
      ['ぱ', 'は', 1],
      ['ぴ', 'ひ', 1],
      ['ぷ', 'ふ', 1],
      ['ぺ', 'へ', 1],
      ['ぽ', 'ほ', 1],
      ['ガ', 'カ', 2],
      ['ジ', 'シ', 2],
      ['ダ', 'タ', 2],
      ['バ', 'ハ', 2],
      ['パ', 'ハ', 1],
      ['ピ', 'ヒ', 1],
      ['プ', 'フ', 1],
      ['ペ', 'ヘ', 1],
      ['ポ', 'ホ', 1],
    ];
    for (const [derived, base, delta] of pairs) {
      const dSpec = getGlyphStrokeSpec(derived)!;
      const bSpec = getGlyphStrokeSpec(base)!;
      expect(dSpec.strokes.length, `${derived} vs ${base}`).toBe(bSpec.strokes.length + delta);
    }
  });
});

describe('M2 Оценка черт evaluatePracticeStrokes', () => {
  it('возвращает empty с contourScore=0 для пустого холста', () => {
    const ref = getGlyphStrokeSpec('あ')!.strokes;
    const res = evaluatePracticeStrokes([], ref);
    expect(res.status).toBe('empty');
    expect(res.contourScore).toBe(0);
    expect(res.userStrokes).toBe(0);
    expect(res.expectedStrokes).toBe(ref.length);
    expect(res.reversedStrokes).toEqual([]);
  });

  it('возвращает pass при точном или слегка смещённом совпадении черт и направления', () => {
    const ref = getGlyphStrokeSpec('日')!.strokes;
    const exact = evaluatePracticeStrokes(toUserStrokes('日'), ref);
    expect(exact.status).toBe('pass');
    expect(exact.strokeCountMatch).toBe(true);
    expect(exact.reversedStrokes).toEqual([]);
    expect(exact.contourScore).toBeGreaterThanOrEqual(95);

    const slightShift = evaluatePracticeStrokes(toUserStrokes('日', 0.02, -0.02), ref);
    expect(slightShift.status).toBe('pass');
    expect(slightShift.strokeCountMatch).toBe(true);
    expect(slightShift.reversedStrokes).toEqual([]);
    expect(slightShift.contourScore).toBeGreaterThanOrEqual(65);
  });

  it('при несовпадении числа черт ставит strokeCountMatch=false и НЕ заполняет reversedStrokes', () => {
    const ref = getGlyphStrokeSpec('日')!.strokes; // 4 черты
    // Нарисовали только 2 черты (даже если одна из них в обратную сторону)
    const twoReversed: PracticeStroke[] = [
      [...toUserStrokes('日')[0]!].reverse(),
      toUserStrokes('日')[1]!,
    ];
    const res2 = evaluatePracticeStrokes(twoReversed, ref);
    expect(res2.strokeCountMatch).toBe(false);
    expect(res2.reversedStrokes).toEqual([]);
    expect(res2.status).toBe('retry');

    // Разница в 1 черту с высоким покрытием контура (≥60) -> 'close', но reversedStrokes всё равно []
    const ref3 = getGlyphStrokeSpec('あ')!.strokes; // 3 черты
    const mergedLike: PracticeStroke[] = [
      [...toUserStrokes('あ')[0]!].reverse(),
      [...toUserStrokes('あ')[1]!, ...toUserStrokes('あ')[2]!],
    ];
    const resClose = evaluatePracticeStrokes(mergedLike, ref3);
    expect(resClose.strokeCountMatch).toBe(false);
    expect(resClose.reversedStrokes).toEqual([]);
    expect(resClose.contourScore).toBeGreaterThanOrEqual(60);
    expect(resClose.status).toBe('close');

    // Разница в 1 черту с плохим контуром -> 'retry'
    const farOneLess: PracticeStroke[] = [
      [
        { x: 0.02, y: 0.02 },
        { x: 0.08, y: 0.08 },
      ],
      [
        { x: 0.92, y: 0.92 },
        { x: 0.98, y: 0.98 },
      ],
    ];
    const resFar = evaluatePracticeStrokes(farOneLess, ref3);
    expect(resFar.strokeCountMatch).toBe(false);
    expect(resFar.reversedStrokes).toEqual([]);
    expect(resFar.status).toBe('retry');
  });

  it('при точном числе черт находит перевёрнутые черты (1-based) и не возвращает pass', () => {
    const ref = getGlyphStrokeSpec('十')!.strokes; // 2 черты
    const strokes = toUserStrokes('十');
    const secondReversed: PracticeStroke[] = [strokes[0]!, [...strokes[1]!].reverse()];

    const res = evaluatePracticeStrokes(secondReversed, ref);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.reversedStrokes).toEqual([2]);
    expect(res.status).not.toBe('pass');
  });

  it('возвращает retry с низким contourScore при чертах далеко от образца', () => {
    const ref = getGlyphStrokeSpec('一')!.strokes;
    const offContour: PracticeStroke[] = [
      [
        { x: 0.05, y: 0.05 },
        { x: 0.20, y: 0.05 },
      ],
    ];
    const res = evaluatePracticeStrokes(offContour, ref);
    expect(res.contourScore).toBeLessThan(45);
    expect(res.status).toBe('retry');
    expect(res.perStroke[0]?.status).toBe('bad');
  });

  it('отклоняет хаотичные каракули и петли поверх знака ね даже при совпадении числа черт (2/2)', () => {
    const ref = getGlyphStrokeSpec('ね')!.strokes; // 2 черты
    const scribble1: PracticeStroke = [
      { x: 0.1, y: 0.8 },
      { x: 0.5, y: 0.1 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.2 },
      { x: 0.85, y: 0.4 },
      { x: 0.15, y: 0.7 },
      { x: 0.75, y: 0.2 },
      { x: 0.3, y: 0.9 },
    ];
    const scribble2: PracticeStroke = [
      { x: 0.2, y: 0.5 },
      { x: 0.7, y: 0.1 },
      { x: 0.3, y: 0.9 },
      { x: 0.8, y: 0.3 },
      { x: 0.1, y: 0.4 },
      { x: 0.9, y: 0.85 },
      { x: 0.4, y: 0.15 },
      { x: 0.85, y: 0.75 },
    ];
    const res = evaluatePracticeStrokes([scribble1, scribble2], ref);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.status).toBe('retry');
    expect(res.contourScore).toBeLessThan(40);
    expect(res.perStroke).toHaveLength(2);
    expect(res.perStroke[0]?.status).toBe('bad');
    expect(res.perStroke[1]?.status).toBe('bad');
    expect(res.perStroke.some((s) => s.reason === 'length')).toBe(true);
  });

  it('подсвечивает именно ошибочную черту, если первая верная, а вторая — каракуля', () => {
    const ref = getGlyphStrokeSpec('ね')!.strokes;
    const goodFirst = toUserStrokes('ね')[0]!;
    const wildSecond: PracticeStroke = [
      { x: 0.15, y: 0.2 },
      { x: 0.85, y: 0.8 },
      { x: 0.2, y: 0.85 },
      { x: 0.8, y: 0.15 },
      { x: 0.25, y: 0.5 },
      { x: 0.9, y: 0.6 },
      { x: 0.1, y: 0.9 },
    ];
    const res = evaluatePracticeStrokes([goodFirst, wildSecond], ref);
    expect(res.status).not.toBe('pass');
    expect(res.perStroke[0]?.status).toBe('ok');
    expect(res.perStroke[1]?.status).toBe('bad');
  });

  it('отклоняет перепутанный порядок черт (например, 2-я черта вместо 1-й на 十)', () => {
    const ref = getGlyphStrokeSpec('十')!.strokes;
    const strokes = toUserStrokes('十');
    const swapped: PracticeStroke[] = [strokes[1]!, strokes[0]!];
    const res = evaluatePracticeStrokes(swapped, ref);
    expect(res.strokeCountMatch).toBe(true);
    expect(res.status).toBe('retry');
    expect(res.perStroke.every((s) => s.status === 'bad')).toBe(true);
  });
});

describe('M2 Статистика прописей, очередь повтора и авто-выпуск', () => {
  it('applyPracticeStat не трогает hard, считает попытки/ошибки и снимает ошибки при успехе', () => {
    let map: Readonly<Record<string, PracticeCharStat>> = {};

    // Промах -> attempts=1, errors=1, hard=false
    map = applyPracticeStat(map, 'あ', false, 35, 1000);
    expect(map['あ']).toEqual({ attempts: 1, errors: 1, lastScore: 35, hard: false, updatedAt: 1000 });
    expect(needsRetry(map['あ'])).toBe(true);

    // Ручная отметка «Трудный ★» сохраняется при последующих applyPracticeStat
    map = togglePracticeHardMap(map, 'あ', 2000);
    expect(map['あ']?.hard).toBe(true);

    // Успех уменьшает errors до 0, но hard остаётся true
    map = applyPracticeStat(map, 'あ', true, 88, 3000);
    expect(map['あ']).toEqual({ attempts: 2, errors: 0, lastScore: 88, hard: true, updatedAt: 3000 });
    expect(needsRetry(map['あ'])).toBe(true);

    // Снятие звёздочки выпускает знак
    map = togglePracticeHardMap(map, 'あ', 4000);
    expect(needsRetry(map['あ'])).toBe(false);

    // Обычный знак без hard: 2 ошибки -> 2 прохода -> авто-выпуск
    map = applyPracticeStat(map, 'い', false, 20, 5000);
    map = applyPracticeStat(map, 'い', false, 30, 5100);
    expect(map['い']?.errors).toBe(2);
    map = applyPracticeStat(map, 'い', true, 80, 5200);
    expect(map['い']?.errors).toBe(1);
    expect(needsRetry(map['い'])).toBe(true);
    map = applyPracticeStat(map, 'い', true, 90, 5300);
    expect(map['い']?.errors).toBe(0);
    expect(map['い']?.hard).toBe(false);
    expect(needsRetry(map['い'])).toBe(false);
  });

  it('buildRetryPool фильтрует и сортирует по убыванию errors и возрастанию lastScore', () => {
    const pool: PracticeItem[] = [
      { char: 'あ', label: 'a', sublabel: 'a', group: 'あ-行', script: 'hiragana' },
      { char: 'い', label: 'i', sublabel: 'i', group: 'あ-行', script: 'hiragana' },
      { char: 'う', label: 'u', sublabel: 'u', group: 'あ-行', script: 'hiragana' },
      { char: 'え', label: 'e', sublabel: 'e', group: 'あ-行', script: 'hiragana' },
    ];
    const stats: Record<string, PracticeCharStat> = {
      'あ': { attempts: 2, errors: 1, lastScore: 50, hard: false, updatedAt: 1 },
      'い': { attempts: 3, errors: 2, lastScore: 40, hard: false, updatedAt: 2 },
      'う': { attempts: 1, errors: 0, lastScore: 95, hard: true, updatedAt: 3 },
      'え': { attempts: 1, errors: 0, lastScore: 90, hard: false, updatedAt: 4 },
    };
    const retry = buildRetryPool(pool, stats);
    expect(retry.map((i) => i.char)).toEqual(['い', 'あ', 'う']);
  });
});

describe('M2 Совместимость practiceStats и оверлеи старых бэкапов в data.ts / docValidators.ts', () => {
  it('отсутствующий practiceStats даёт {}, валидный раундтрипится, невалидный отбрасывается', () => {
    const base = seedState();
    expect(readUiData(base).practiceStats).toEqual({});

    const validStat: PracticeCharStat = {
      attempts: 3,
      errors: 1,
      lastScore: 72,
      hard: true,
      updatedAt: 1_700_000_000_000,
    };
    expect(isValidKnownDocData('practiceStats', validStat)).toBe(true);
    expect(isValidKnownDocData('practiceStats', { ...validStat, attempts: -1 })).toBe(false);
    expect(isValidKnownDocData('practiceStats', { ...validStat, lastScore: 101 })).toBe(false);
    expect(isValidKnownDocData('practiceStats', { ...validStat, hard: 'yes' })).toBe(false);
    expect(isValidKnownDocData('practiceStats', { attempts: 1, errors: 0, lastScore: 80 })).toBe(false);

    const diff = computeUiDiff(base, 'practiceStats', { '日': validStat }, 'dev1');
    const docs = { ...base.docs };
    for (const d of diff) docs[d.id] = d;
    // Подмешаем битую запись в docs напрямую
    docs['practiceStats:月'] = {
      id: 'practiceStats:月',
      col: 'practiceStats',
      data: { attempts: -5, errors: 0, lastScore: 200, hard: false, updatedAt: 1 },
      o: 99,
      v: 1,
      u: '2026-12-01T00:00:00.000Z',
      by: 'bad',
      del: false,
    };
    const nextUi = readUiData({ ...base, docs });
    expect(nextUi.practiceStats).toEqual({ '日': validStat });
  });

  it('overlayDebt и overlayProject обновляют старые нередактированные записи, но сохраняют пользовательские правки', () => {
    const base = seedState();
    const legacyDebts = defaultDebts.map((d) => {
      if (d.id === 'd5') {
        return { ...d, due: '2027-01-15', deadlineLabel: 'до 15.01.2027' };
      }
      if (d.id === 'd6') {
        return { ...d, title: 'New 3DS LL — платёж №2 (досрочно в янв.)' };
      }
      if (d.id === 'd7') {
        return { ...d, title: 'Моё кастомное название рассрочки' };
      }
      return d;
    });

    const legacyProject = {
      ...DEFAULT_JP28_PROJECT,
      stages: DEFAULT_JP28_PROJECT.stages!.map((st) => {
        if (st.code !== '01') return st;
        return {
          ...st,
          steps: st.steps.map((s) => {
            if (s.id === 's1_2') {
              return { ...s, guide: 'Старый гайд: кластер (26 400 ₽) с резервом' };
            }
            if (s.id === 's1_3') {
              return { ...s, guide: 'Мой личный конспект по Школе 21' };
            }
            return s;
          }),
        };
      }),
    };

    const docs = { ...base.docs };
    for (const r of [
      ...seedList(base, 'debts', legacyDebts, 'seed'),
      ...seedList(base, 'projects', [legacyProject], 'seed'),
    ]) {
      docs[r.id] = r;
    }

    const ui = readUiData({ ...base, docs });

    const d5 = ui.debts.find((d) => d.id === 'd5')!;
    const d6 = ui.debts.find((d) => d.id === 'd6')!;
    const d7 = ui.debts.find((d) => d.id === 'd7')!;
    expect(d5.due).toBe('2027-02-09');
    expect(d5.deadlineLabel).toBe('до 09.02.2027');
    expect(ui.debts.indexOf(d5)).toBeGreaterThan(ui.debts.indexOf(d6));
    expect(d6.title).toBe('New 3DS LL — платёж №2');
    expect(d7.title).toBe('Моё кастомное название рассрочки');

    const s1_2 = ui.projects[0]!.stages![0]!.steps.find((s) => s.id === 's1_2')!;
    const s1_3 = ui.projects[0]!.stages![0]!.steps.find((s) => s.id === 's1_3')!;
    const seedS1_2 = defaultPlanStages[0]!.steps.find((s) => s.id === 's1_2')!;
    expect(s1_2.guide).toBe(seedS1_2.guide);
    expect(s1_2.guide).toContain('28 086');
    expect(s1_3.guide).toBe('Мой личный конспект по Школе 21');
  });
});

describe('SVG path sampler getSvgPathStart & sampleSvgPath (KanjiVG C/c/S/s)', () => {
  it('извлекает стартовую точку M/m и сэмплирует кривые C/c/S/s в координаты [0..1]', () => {
    const start = getSvgPathStart('M31.01,33c0.88,0.88,2.75,1.82,5.25,1.75');
    expect(start).toEqual([31.01, 33]);

    // Абсолютная M + относительная c + гладкое продолжение s + отрицательные компактные числа
    const pts = sampleSvgPath('M20,20c10-5,20,5,30,0s20-10,30,10', 100, 6);
    expect(pts.length).toBeGreaterThanOrEqual(13);
    expect(pts[0]).toEqual([0.2, 0.2]);
    expect(pts[pts.length - 1]).toEqual([0.8, 0.3]);
    for (const [x, y] of pts) {
      expect(Number.isFinite(x) && x >= 0 && x <= 1).toBe(true);
      expect(Number.isFinite(y) && y >= 0 && y <= 1).toBe(true);
    }

    // Абсолютные C + S
    const absPts = sampleSvgPath('M10,50 C30,10 60,10 80,50 S100,80 90,90', 100, 4);
    expect(absPts[0]).toEqual([0.1, 0.5]);
    expect(absPts[absPts.length - 1]).toEqual([0.9, 0.9]);
    expect(getSvgPathStart('invalid')).toBeNull();
    expect(sampleSvgPath('')).toEqual([]);
  });
});
