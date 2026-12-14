import { describe, expect, it } from 'vitest';
import { HIRAGANA_SEED, KATAKANA_SEED } from '../../src/data/kana';
import {
  buildKanaQuizQuestion,
  checkKanaTextAnswer,
  countKanaMastered,
  findPeerKana,
  getKanaAssociation,
  getKanaMnemonic,
  getKanaRows,
  getKanaRuReading,
} from '../../src/ui/dash/kanaHelpers';
import { applyPracticeStat } from '../../src/ui/dash/practiceEval';

describe('Kana Alphabet Trainer (Азбука あ/ア)', () => {
  it('groups basic Hiragana & Katakana into 10 Gojuon rows aligned on 5 vowel slots (46 chars each)', () => {
    const hRows = getKanaRows('hiragana', false);
    const kRows = getKanaRows('katakana', false);
    expect(hRows).toHaveLength(10);
    expect(kRows).toHaveLength(10);
    expect(hRows.flatMap((r) => r.entries)).toHaveLength(46);
    expect(kRows.flatMap((r) => r.entries)).toHaveLength(46);

    // や-行 должен иметь 3 знака в слотах a(0), u(2), o(4)
    const yaRow = hRows.find((r) => r.id === 'や-行');
    expect(yaRow?.cells[0]?.char).toBe('や');
    expect(yaRow?.cells[1]).toBeNull();
    expect(yaRow?.cells[2]?.char).toBe('ゆ');
    expect(yaRow?.cells[3]).toBeNull();
    expect(yaRow?.cells[4]?.char).toBe('よ');

    // С дакутэном добавляется ещё 5 рядов (25 знаков -> 71 всего)
    const hAll = getKanaRows('hiragana', true);
    expect(hAll).toHaveLength(15);
    expect(hAll.flatMap((r) => r.entries)).toHaveLength(HIRAGANA_SEED.length);
  });

  it('provides Russian phonetic reading, rich visual association, example word, and peer mapping for all 142 Kana characters', () => {
    for (const entry of [...HIRAGANA_SEED, ...KATAKANA_SEED]) {
      expect(getKanaRuReading(entry.romaji).length).toBeGreaterThan(0);
      expect(getKanaMnemonic(entry).length).toBeGreaterThan(10);
      const assoc = getKanaAssociation(entry);
      expect(assoc.keyword.length).toBeGreaterThan(2);
      expect(assoc.keyword).not.toMatch(/^Слог «/);
      expect(assoc.visual.length).toBeGreaterThan(10);
      expect(assoc.exampleJa.length).toBeGreaterThan(0);
      expect(assoc.exampleRu.length).toBeGreaterThan(0);
      const peer = findPeerKana(entry);
      expect(peer?.script).toBe(entry.script === 'hiragana' ? 'katakana' : 'hiragana');
      expect(peer?.romaji).toBe(entry.romaji);
    }
    expect(getKanaRuReading('shi')).toBe('си');
    expect(getKanaRuReading('tsu')).toBe('цу');
    expect(getKanaRuReading('chi')).toBe('ти');
  });

  it('counts Hiragana & Katakana mastery from shared practiceStats', () => {
    let stats = applyPracticeStat({}, 'あ', true, 100);
    stats = applyPracticeStat(stats, 'い', false, 30);
    stats = applyPracticeStat(stats, 'ア', true, 90);

    const summary = countKanaMastered(stats);
    expect(summary.hiragana).toBe(1);
    expect(summary.hiraganaTotal).toBe(46);
    expect(summary.katakana).toBe(1);
    expect(summary.katakanaTotal).toBe(46);
    expect(summary.total).toBe(2);
    expect(summary.totalBasic).toBe(92);
  });

  it('builds a 4-option quiz question with distinct romaji readings and prefers unmastered items', () => {
    const firstRow = getKanaRows('hiragana', false)[0]!.entries;
    // Освоим 4 из 5 знаков первого ряда, оставив только 'お'
    let stats = applyPracticeStat({}, 'あ', true, 100);
    stats = applyPracticeStat(stats, 'い', true, 100);
    stats = applyPracticeStat(stats, 'う', true, 100);
    stats = applyPracticeStat(stats, 'え', true, 100);

    const q = buildKanaQuizQuestion(firstRow, stats, null, () => 0);
    expect(q).not.toBeNull();
    expect(q!.target.char).toBe('お');
    expect(q!.options).toHaveLength(4);
    expect(q!.options.filter((o) => o.isCorrect)).toHaveLength(1);
    const romajis = new Set(q!.options.map((o) => o.romaji));
    expect(romajis.size).toBe(4);
  });

  it('accepts both romaji, common aliases, and Russian phonetic answers in typed mode', () => {
    const shi = HIRAGANA_SEED.find((k) => k.char === 'し')!;
    const tsu = KATAKANA_SEED.find((k) => k.char === 'ツ')!;
    const wo = HIRAGANA_SEED.find((k) => k.char === 'を')!;

    expect(checkKanaTextAnswer('shi', shi)).toBe(true);
    expect(checkKanaTextAnswer('si', shi)).toBe(true);
    expect(checkKanaTextAnswer('си', shi)).toBe(true);
    expect(checkKanaTextAnswer('ka', shi)).toBe(false);

    expect(checkKanaTextAnswer('tsu', tsu)).toBe(true);
    expect(checkKanaTextAnswer('цу', tsu)).toBe(true);
    expect(checkKanaTextAnswer('о', wo)).toBe(true);
    expect(checkKanaTextAnswer('wo', wo)).toBe(true);
  });
});
