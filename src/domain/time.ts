import type { DayKey, Iso } from './types';

const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS_RU = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MONTHS_RU = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export interface DayParts {
  y: number;
  m: number;
  d: number;
}

export function formatDay(y: number, m: number, d: number): DayKey {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function dayParts(day: DayKey): DayParts {
  return { y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)), d: Number(day.slice(8, 10)) };
}

/** m — номер месяца 1..12. */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function isDayKey(s: string): s is DayKey {
  if (!DAY_RE.test(s)) return false;
  const { y, m, d } = dayParts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** Возвращает null для несуществующей даты, например 30 февраля. */
export function makeDay(y: number, m: number, d: number): DayKey | null {
  const key = formatDay(y, m, d);
  return isDayKey(key) ? key : null;
}

export function monthOf(day: DayKey): string {
  return day.slice(0, 7);
}

/** Дни как целые числа от эпохи. Работает только с датами без времени. */
function epochDay(day: DayKey): number {
  const { y, m, d } = dayParts(day);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function fromEpochDay(n: number): DayKey {
  const dt = new Date(n * DAY_MS);
  return formatDay(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(day: DayKey, n: number): DayKey {
  return fromEpochDay(epochDay(day) + n);
}

/** Сколько дней от from до to. Положительно, если to позже. */
export function daysBetween(from: DayKey, to: DayKey): number {
  return epochDay(to) - epochDay(from);
}

/** ISO-день недели: 1 = пн … 7 = вс. */
export function weekday(day: DayKey): number {
  const w = new Date(epochDay(day) * DAY_MS).getUTCDay();
  return w === 0 ? 7 : w;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

/**
 * Бизнес-дата момента в заданном часовом поясе.
 * Пример: 22:30 UTC 10 окт в Europe/Moscow → '2026-10-11'.
 */
export function dayOf(instant: Date, tz: string): DayKey {
  let dtf = dtfCache.get(tz);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dtfCache.set(tz, dtf);
  }
  const parts = dtf.formatToParts(instant);
  const pick = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  return formatDay(pick('year'), pick('month'), pick('day'));
}

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function nowIso(): Iso {
  return new Date().toISOString();
}

export function formatDayRu(day: DayKey): string {
  const { m, d } = dayParts(day);
  const wd = WEEKDAYS_RU[weekday(day) - 1] ?? '';
  return `${wd}, ${d} ${MONTHS_RU[m - 1] ?? ''}`;
}

/** «сегодня» / «вчера» / «завтра» или «сб, 10 окт». */
export function formatDayRelative(day: DayKey, today: DayKey): string {
  const diff = daysBetween(day, today);
  if (diff === 0) return 'сегодня';
  if (diff === 1) return 'вчера';
  if (diff === -1) return 'завтра';
  return formatDayRu(day);
}