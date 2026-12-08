import { daysBetween } from '../domain/time';
import type { DayKey } from '../domain/types';

/** Файлы из public/bg/. Порядок любой, от 6 до 10 штук. */
export const FRAMES: readonly string[] = [
  'v2/01.jpg',
  'v2/02.jpg',
  'v2/03.jpg',
  'v2/04.jpg',
  'v2/05.jpg',
  'v2/06.jpg',
  'v2/07.jpg',
  'v2/08.jpg',
];

/** Один и тот же кадр на весь день, на следующий день следующий. */
export function frameFor(day: DayKey): string | null {
  if (FRAMES.length === 0) return null;
  const n = daysBetween('2026-01-01', day);
  const i = ((n % FRAMES.length) + FRAMES.length) % FRAMES.length;
  const file = FRAMES[i];
  return file ? `${import.meta.env.BASE_URL}bg/${file}` : null;
}