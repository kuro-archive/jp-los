import { daysBetween } from '../domain/time';
import type { DayKey } from '../domain/types';

/** Файлы из public/bg/. Порядок любой, от 6 до 10 штук. */
export const FRAMES: readonly string[] = [
  '01.jpg',
  '02.jpg',
  '03.jpg',
  '04.jpg',
  '05.jpg',
  '06.jpg',
  '07.jpg',
  '08.jpg',
];

/** Один и тот же кадр на весь день, на следующий день следующий. */
export function frameFor(day: DayKey): string | null {
  if (FRAMES.length === 0) return null;
  const n = daysBetween('2026-01-01', day);
  const i = ((n % FRAMES.length) + FRAMES.length) % FRAMES.length;
  const file = FRAMES[i];
  return file ? `${import.meta.env.BASE_URL}bg/${file}` : null;
}