import type { Ymd } from './model';

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function toYmd(date: Date): Ymd {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function fromYmd(value: Ymd): Date {
  const parts = value.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return new Date(y, m - 1, d);
}

export function addDays(value: Ymd, delta: number): Ymd {
  const date = fromYmd(value);
  date.setDate(date.getDate() + delta);
  return toYmd(date);
}

/** Первое число месяца, сдвинутого на delta. */
export function addMonths(value: Ymd, delta: number): Ymd {
  const date = fromYmd(value);
  date.setDate(1);
  date.setMonth(date.getMonth() + delta);
  return toYmd(date);
}

export function mondayOf(value: Ymd): Ymd {
  const offset = (fromYmd(value).getDay() + 6) % 7;
  return addDays(value, -offset);
}

function utcDay(value: Ymd): number {
  const d = fromYmd(value);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

export function daysBetween(from: Ymd, to: Ymd): number {
  return Math.round((utcDay(to) - utcDay(from)) / 86_400_000);
}

export function weekDays(anchor: Ymd): Ymd[] {
  const start = mondayOf(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function monthDays(anchor: Ymd): Ymd[] {
  const first = fromYmd(anchor);
  first.setDate(1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const start = mondayOf(toYmd(first));
  const end = addDays(mondayOf(toYmd(last)), 6);
  const count = daysBetween(start, end) + 1;
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const;
const WEEKDAYS_LOWER = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;
export const MONTHS_GEN = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
] as const;
export const MONTHS_NOM = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
] as const;

/** «вт, 1 дек» */
export function formatHeaderDate(value: Ymd): string {
  const d = fromYmd(value);
  return `${WEEKDAYS_LOWER[d.getDay()]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}

/** «1 дек» */
export function formatShort(value: Ymd): string {
  const d = fromYmd(value);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}