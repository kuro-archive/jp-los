import { describe, expect, it } from 'vitest';
import {
  assertMinor,
  formatMoney,
  parseMinor,
  roundDivHalfAway,
  toBaseMinor,
} from '../../src/domain/money';

// Форматирование использует узкие и неразрывные пробелы: сравниваем с нормализацией.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('toBaseMinor', () => {
  it('RUB без конвертации', () => {
    expect(toBaseMinor(1000, 'RUB', 1_000_000)).toBe(1000);
  });

  it('JPY: ¥38 000 при курсе 0,75 дают 28 500 ₽', () => {
    expect(toBaseMinor(38_000, 'JPY', 750_000)).toBe(2_850_000);
  });

  it('USD: $10 при курсе 92,5', () => {
    expect(toBaseMinor(1000, 'USD', 92_500_000)).toBe(92_500);
  });

  it('без курса бросает ошибку', () => {
    expect(() => toBaseMinor(1, 'JPY', null)).toThrow();
  });
});

describe('roundDivHalfAway', () => {
  it('округляет половину от нуля', () => {
    expect(roundDivHalfAway(5n, 2n)).toBe(3n);
    expect(roundDivHalfAway(-5n, 2n)).toBe(-3n);
  });

  it('обычное округление вниз', () => {
    expect(roundDivHalfAway(7n, 3n)).toBe(2n);
  });
});

describe('parseMinor', () => {
  it('целая сумма в рублях', () => {
    expect(parseMinor('350', 'RUB')).toBe(35_000);
  });

  it('дробная часть через запятую', () => {
    expect(parseMinor('1,5', 'RUB')).toBe(150);
  });

  it('пробелы внутри числа убираются', () => {
    expect(parseMinor('1 500', 'RUB')).toBe(150_000);
  });

  it('нечисло даёт null', () => {
    expect(parseMinor('abc', 'RUB')).toBeNull();
  });
});

describe('formatMoney', () => {
  it('отрицательный долг с типографским минусом', () => {
    expect(plain(formatMoney(-7_558_700, 'RUB'))).toBe('−75 587 ₽');
  });
});

describe('assertMinor', () => {
  it('дробное значение недопустимо', () => {
    expect(() => assertMinor(1.5)).toThrow();
  });

  it('целое значение проходит', () => {
    expect(() => assertMinor(10)).not.toThrow();
  });
});