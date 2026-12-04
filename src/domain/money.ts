import type { Currency } from './types';

export const BASE_CURRENCY = 'RUB' as const;

/** Курс хранится целым: RUB за 1 единицу валюты × 10⁶. */
export const RATE_SCALE = 1_000_000;

export const CURRENCY_EXP: Readonly<Record<Currency, number>> = { RUB: 2, JPY: 0, USD: 2, EUR: 2 };
export const CURRENCY_SYMBOL: Readonly<Record<Currency, string>> = {
  RUB: '₽',
  JPY: '¥',
  USD: '$',
  EUR: '€',
};

const NBSP = '\u00a0';
const THIN_NBSP = '\u202f';
const MINUS = '\u2212';
const NUMERIC_RE = /^(\d+)(?:\.(\d+))?$/;

export function isCurrency(s: string): s is Currency {
  return Object.hasOwn(CURRENCY_EXP, s);
}

export function assertMinor(n: number, label = 'сумма'): void {
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`${label}: нужно целое безопасное число, получено ${n}`);
  }
}

/** Деление с округлением half-away-from-zero. Целочисленно, без погрешностей float. */
export function roundDivHalfAway(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new RangeError('делитель должен быть больше нуля');
  const q = n / d; // BigInt-деление отбрасывает дробную часть к нулю
  const r = n % d; // знак остатка совпадает со знаком делимого
  const twiceAbsRem = (r < 0n ? -r : r) * 2n;
  if (twiceAbsRem >= d) return n < 0n ? q - 1n : q + 1n;
  return q;
}

/**
 * Снимок суммы в базовой валюте (минорные единицы RUB).
 * baseAmt = round(amt × rateMicro × 10^(baseExp − curExp) / 10⁶)
 * Пример: 38000 ¥ при курсе 580000 → 2 204 000 коп. = 22 040 ₽.
 */
export function toBaseMinor(amt: number, cur: Currency, rateMicro: number | null): number {
  assertMinor(amt);
  if (cur === BASE_CURRENCY) return amt;
  if (rateMicro === null || !Number.isSafeInteger(rateMicro) || rateMicro <= 0) {
    throw new Error(`Нет курса ${cur} → ${BASE_CURRENCY}`);
  }
  const shift = CURRENCY_EXP[BASE_CURRENCY] - CURRENCY_EXP[cur];
  let num = BigInt(amt) * BigInt(rateMicro);
  let den = BigInt(RATE_SCALE);
  if (shift >= 0) num *= 10n ** BigInt(shift);
  else den *= 10n ** BigInt(-shift);
  return Number(roundDivHalfAway(num, den));
}

/** Пробелы убираются, запятая становится точкой. */
function normalizeNumeric(s: string): string {
  return s.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
}

/** «18 400» (RUB) → 1840000. Возвращает null, если формат неверный или знаков после запятой больше, чем у валюты. */
export function parseMinor(input: string, cur: Currency): number | null {
  const m = NUMERIC_RE.exec(normalizeNumeric(input));
  if (!m) return null;
  const intPart = m[1] ?? '';
  const frac = m[2] ?? '';
  const exp = CURRENCY_EXP[cur];
  if (frac.length > exp) return null;
  const n = Number(intPart + frac.padEnd(exp, '0'));
  return Number.isSafeInteger(n) ? n : null;
}

/** «0,58» → 580000. Не больше 6 знаков. */
export function parseRateMicro(input: string): number | null {
  const m = NUMERIC_RE.exec(normalizeNumeric(input));
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > 6) return null;
  const n = Number((m[1] ?? '') + frac.padEnd(6, '0'));
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

export function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THIN_NBSP);
}

export interface FormatOptions {
  /** Показывать «+» для положительных. */
  sign?: boolean;
  /** Всегда показывать копейки/сены, даже при нуле. */
  alwaysMinor?: boolean;
}

/** 1840000 RUB → «18 400 ₽». Минус типографский «−», не дефис. */
export function formatMoney(minor: number, cur: Currency, opts: FormatOptions = {}): string {
  assertMinor(minor);
  const exp = CURRENCY_EXP[cur];
  const scale = 10 ** exp;
  const abs = Math.abs(minor);
  const frac = abs % scale;
  const whole = (abs - frac) / scale;
  let body = groupDigits(String(whole));
  if (exp > 0 && (opts.alwaysMinor === true || frac !== 0)) {
    body += ',' + String(frac).padStart(exp, '0');
  }
  const sign = minor < 0 ? MINUS : opts.sign === true && minor > 0 ? '+' : '';
  return `${sign}${body}${NBSP}${CURRENCY_SYMBOL[cur]}`;
}
