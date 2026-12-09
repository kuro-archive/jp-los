import { useEffect, useRef, useState } from 'preact/hooks';
import type { Ymd } from './model';

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (): void => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Текущее время в мс, обновляется раз в intervalMs. */
export function useClock(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Если дата сменилась через полночь, а пользователь не уходил со «вчерашнего сегодня»,
 * автоматически переводит выбранную дату на новое `today`. Ручной выбор другой даты сохраняется.
 */
export function resolveMidnightRollover(
  selected: Ymd,
  prevToday: Ymd,
  nextToday: Ymd,
): Ymd {
  if (prevToday !== nextToday && selected === prevToday) return nextToday;
  return selected;
}

export function useSyncToday(
  today: Ymd,
): readonly [Ymd, (next: Ymd | ((prev: Ymd) => Ymd)) => void] {
  const [day, setDay] = useState<Ymd>(today);
  const prevTodayRef = useRef<Ymd>(today);

  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (prevToday !== today) {
      prevTodayRef.current = today;
      setDay((cur) => resolveMidnightRollover(cur, prevToday, today));
    }
  }, [today]);

  return [day, setDay] as const;
}
