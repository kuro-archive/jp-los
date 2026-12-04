import type { DayKey, RecordId, Schedule } from './types';
import { addDays, daysBetween, daysInMonth, dayParts, weekday } from './time';

/** Окно поиска следующего срока. Самый редкий график (interval до 365) укладывается с запасом. */
const SEARCH_DAYS = 400;

export function validateSchedule(s: Schedule): string | null {
  switch (s.kind) {
    case 'interval':
      return Number.isInteger(s.everyDays) && s.everyDays >= 1 && s.everyDays <= 365
        ? null
        : 'интервал: от 1 до 365 дней';
    case 'weekly': {
      const valid =
        s.weekdays.length > 0 &&
        s.weekdays.every((w) => Number.isInteger(w) && w >= 1 && w <= 7) &&
        new Set(s.weekdays).size === s.weekdays.length;
      return valid ? null : 'недельный график: дни 1–7 без повторов, хотя бы один';
    }
    case 'monthly':
      return Number.isInteger(s.day) && s.day >= 1 && s.day <= 31
        ? null
        : 'месячный график: день от 1 до 31';
    case 'cycle':
      return Number.isInteger(s.on) &&
        Number.isInteger(s.off) &&
        s.on >= 1 &&
        s.off >= 0 &&
        s.on + s.off <= 365
        ? null
        : 'цикл: on ≥ 1, off ≥ 0, on + off ≤ 365';
  }
}

/**
 * Попадает ли день в график.
 * Месячный график: в коротких месяцах срабатывает последний день месяца.
 */
export function isDueDay(s: Schedule, day: DayKey): boolean {
  switch (s.kind) {
    case 'interval': {
      const n = daysBetween(s.anchor, day);
      return n >= 0 && n % s.everyDays === 0;
    }
    case 'weekly':
      return s.weekdays.includes(weekday(day));
    case 'monthly': {
      const { y, m, d } = dayParts(day);
      return d === Math.min(s.day, daysInMonth(y, m));
    }
    case 'cycle': {
      const n = daysBetween(s.anchor, day);
      return n >= 0 && n % (s.on + s.off) < s.on;
    }
  }
}

/** Первый срок на дату from или позже. */
export function nextDueDay(s: Schedule, from: DayKey): DayKey | null {
  if (s.kind === 'interval' || s.kind === 'cycle') {
    // Якорь в будущем: это первый срок, сканировать не нужно.
    if (daysBetween(from, s.anchor) > 0) return s.anchor;
  }
  for (let i = 0; i <= SEARCH_DAYS; i++) {
    const d = addDays(from, i);
    if (isDueDay(s, d)) return d;
  }
  return null;
}

export function occurrenceKey(ruleId: RecordId, dueDay: DayKey): string {
  return `${ruleId}@${dueDay}`;
}

export interface RuleState {
  id: RecordId;
  schedule: Schedule;
  leadDays: number;
  next: DayKey | null;
}

export interface PlannedOccurrence {
  key: string;
  dueDay: DayKey;
  materializeDay: DayKey;
}

export interface MaterializationPlan {
  occurrences: PlannedOccurrence[];
  /** Новое значение rule.next после применения плана. */
  next: DayKey | null;
}

/**
 * Лениво планирует вхождения правила на сегодня.
 * - Срок создаётся, когда наступает materializeDay = dueDay − leadDays.
 * - Срок старше backlogDays не создаётся: он пропускается без шума.
 *   Так, если приложение не открывали три месяца, платёж не превратится в три просроченные задачи.
 * - Функция чистая: она ничего не пишет, а только возвращает план.
 */
export function planMaterialization(
  rule: RuleState,
  today: DayKey,
  backlogDays = 14,
): MaterializationPlan {
  const windowStart = addDays(today, -backlogDays);
  const occurrences: PlannedOccurrence[] = [];
  let cursor = rule.next;
  let guard = 0;

  while (cursor !== null && guard < 1000) {
    guard++;
    if (cursor < windowStart) {
      // Пропускаем весь хвост старых сроков одним прыжком.
      cursor = nextDueDay(rule.schedule, windowStart);
      continue;
    }
    const materializeDay = addDays(cursor, -rule.leadDays);
    if (materializeDay > today) break;
    occurrences.push({
      key: occurrenceKey(rule.id, cursor),
      dueDay: cursor,
      materializeDay,
    });
    cursor = nextDueDay(rule.schedule, addDays(cursor, 1));
  }

  return { occurrences, next: cursor };
}

/** Отфильтровывает вхождения, которые уже существуют. Это защита от дублей при синхронизации. */
export function newOccurrences(
  plan: MaterializationPlan,
  existingKeys: ReadonlySet<string>,
): PlannedOccurrence[] {
  return plan.occurrences.filter((o) => !existingKeys.has(o.key));
}