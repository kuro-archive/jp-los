import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOf,
  daysBetween,
  daysInMonth,
  formatDayRelative,
  formatDayRu,
  makeDay,
  monthOf,
  weekday,
} from '../../src/domain/time';

describe('календарь', () => {
  it('makeDay отсекает несуществующие даты', () => {
    expect(makeDay(2026, 2, 29)).toBeNull();
    expect(makeDay(2028, 2, 29)).toBe('2028-02-29');
  });

  it('daysInMonth учитывает високосный год', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
  });

  it('addDays переходит через год', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('daysBetween до 24 января', () => {
    expect(daysBetween('2026-12-01', '2027-01-24')).toBe(54);
  });

  it('weekday по ISO: вт = 2, пт = 5', () => {
    expect(weekday('2026-12-01')).toBe(2);
    expect(weekday('2026-10-09')).toBe(5);
  });

  it('monthOf возвращает YYYY-MM', () => {
    expect(monthOf('2026-12-01')).toBe('2026-12');
  });
});

describe('dayOf', () => {
  it('бизнес-дата в московском часовом поясе', () => {
    // 23:30 UTC 30.11 — это 02:30 MSK 01.12
    expect(dayOf(new Date('2026-11-30T23:30:00Z'), 'Europe/Moscow')).toBe('2026-12-01');
  });

  it('бизнес-дата в Нью-Йорке отстаёт от UTC', () => {
    // 03:00 UTC 01.12 — это 22:00 EST 30.11
    expect(dayOf(new Date('2026-12-01T03:00:00Z'), 'America/New_York')).toBe('2026-11-30');
  });
});

describe('подписи дат', () => {
  it('formatDayRu', () => {
    expect(formatDayRu('2026-10-09')).toBe('пт, 9 окт');
  });

  it('formatDayRelative: сегодня и вчера', () => {
    expect(formatDayRelative('2026-12-01', '2026-12-01')).toBe('сегодня');
    expect(formatDayRelative('2026-11-30', '2026-12-01')).toBe('вчера');
  });
});