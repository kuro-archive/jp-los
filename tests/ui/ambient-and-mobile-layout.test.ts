import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACTIVE_AMBIENT_SCENES,
  AMBIENT_SCENES,
  FURIN_SCALE_HZ,
  LOFI_CHORDS,
  TRAIN_BOGIE_OFFSETS_SEC,
  fillStereoNoiseBuffer,
  normalizeAmbientSound,
} from '../../src/ui/dash/ambientAudio';

describe('Живой офлайн-движок эмбиентов (6 сцен) и мобильная ширина 100%', () => {
  it('содержит 6 контрастных активных сцен с описаниями и корректно мигрирует старые ID', () => {
    expect(ACTIVE_AMBIENT_SCENES.map((s) => s.id)).toEqual([
      'rain',
      'fire',
      'train',
      'furin',
      'garden',
      'lofi',
    ]);
    expect(AMBIENT_SCENES.some((s) => s.id === 'off')).toBe(true);
    for (const scene of ACTIVE_AMBIENT_SCENES) {
      expect(scene.label.length).toBeGreaterThan(0);
      expect(scene.desc.length).toBeGreaterThan(10);
    }

    // Мягкая миграция старых ключей из localStorage
    expect(normalizeAmbientSound('wind')).toBe('furin');
    expect(normalizeAmbientSound('vinyl')).toBe('lofi');
    expect(normalizeAmbientSound('fire')).toBe('fire');
    expect(normalizeAmbientSound('garden')).toBe('garden');
    expect(normalizeAmbientSound('unknown')).toBe('rain');
    expect(normalizeAmbientSound(null)).toBe('rain');
  });

  it('имеет валидные музыкальные и ритмические таблицы для Фурина, Поезда и Lo-Fi', () => {
    expect(FURIN_SCALE_HZ.length).toBeGreaterThanOrEqual(5);
    expect(FURIN_SCALE_HZ.every((hz) => hz > 400 && hz < 3000)).toBe(true);

    expect(TRAIN_BOGIE_OFFSETS_SEC).toHaveLength(4);
    expect(TRAIN_BOGIE_OFFSETS_SEC[1]! - TRAIN_BOGIE_OFFSETS_SEC[0]!).toBeCloseTo(0.19, 2);

    expect(LOFI_CHORDS.length).toBeGreaterThanOrEqual(4);
    for (const chord of LOFI_CHORDS) {
      expect(chord.length).toBeGreaterThanOrEqual(4);
      expect(chord.every((hz) => Number.isFinite(hz) && hz >= 80 && hz <= 1000)).toBe(true);
    }
  });

  it('генерирует чистые некоррелированные стерео-каналы без NaN и клиппинга', () => {
    for (const color of ['pink', 'brown'] as const) {
      const left = new Float32Array(4096);
      const right = new Float32Array(4096);
      fillStereoNoiseBuffer(left, right, 44100, color);

      let diffCount = 0;
      for (let i = 0; i < left.length; i++) {
        const l = left[i]!;
        const r = right[i]!;
        expect(Number.isFinite(l)).toBe(true);
        expect(Number.isFinite(r)).toBe(true);
        expect(Math.abs(l)).toBeLessThanOrEqual(1);
        expect(Math.abs(r)).toBeLessThanOrEqual(1);
        if (Math.abs(l - r) > 1e-5) diffCount += 1;
      }
      expect(diffCount).toBeGreaterThan(left.length * 0.9);
    }
  });

  it('растягивает все карточки мобильной Главной на 100% без пустого отступа справа', () => {
    const homeCss = readFileSync(resolve(process.cwd(), 'src/ui/dash/dashboard-home.css'), 'utf8');
    const mobileIdx = homeCss.indexOf('@media (max-width: 768px)');
    expect(mobileIdx).toBeGreaterThan(0);
    const mobileBlock = homeCss.slice(mobileIdx);

    expect(mobileBlock).toContain('align-items: stretch;');
    expect(mobileBlock).toContain('.d-main .d-card,');
    expect(mobileBlock).toContain('width: 100%;');
  });
});
