import { describe, expect, it } from 'vitest';
import { CAREER_WHY_10 } from '../../src/data/career';
import { codeReviewCases } from '../../src/data/dotnet';
import { KANJI_SEED } from '../../src/data/kanji';
import { DEFAULT_CARDS } from '../../src/ui/dash/data';
import { buildInterviewSession } from '../../src/ui/dash/InterviewSim';
import { formatShiftCost } from '../../src/ui/dash/paceHint';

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
