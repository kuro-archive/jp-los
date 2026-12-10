import type { Ymd } from './model';

export type DayMode = 'normal' | 'shift' | 'low';

export const DAY_MODES: ReadonlyArray<{ readonly id: DayMode; readonly label: string }> = [
  { id: 'normal', label: 'Обычный' },
  { id: 'shift', label: 'Смена' },
  { id: 'low', label: 'Мало сил' },
];

export const DAY_MODE_LABELS: Readonly<Record<DayMode, string>> = {
  normal: 'Обычный',
  shift: 'Смена',
  low: 'Мало сил',
};

/**
 * Единый источник правды для режима дня:
 * 1) явный выбор в `dayModes[today]`,
 * 2) legacy-переопределение `rhythmShiftDays[today]`,
 * 3) автоматическая подсказка по наличию смены в этот день.
 */
export function resolveDayMode(
  today: Ymd,
  dayModes: Readonly<Record<Ymd, DayMode>>,
  rhythmShiftDays: Readonly<Record<Ymd, boolean>>,
  hasShiftIncome: boolean,
): DayMode {
  const explicit = dayModes[today];
  if (explicit === 'normal' || explicit === 'shift' || explicit === 'low') return explicit;
  const legacyShift = rhythmShiftDays[today];
  if (legacyShift !== undefined) return legacyShift ? 'shift' : 'normal';
  return hasShiftIncome ? 'shift' : 'normal';
}

export function dailyFlashGoal(mode: DayMode): number {
  if (mode === 'low') return 3;
  if (mode === 'shift') return 5;
  return 10;
}

export function dailyJpGoalMinutes(mode: DayMode): number {
  if (mode === 'low') return 10;
  if (mode === 'shift') return 15;
  return 45;
}

export interface EveningReviewPayload {
  readonly today: Ymd;
  readonly dateLabel: string;
  readonly mode: DayMode;
  readonly habitsDone: number;
  readonly habitsTotal: number;
  readonly jpMinutes: number;
  readonly focusMinutes: number;
  readonly flashCount: number;
  readonly shiftsToday: number;
  readonly openTasksCount: number;
  readonly reflection: string;
  readonly tomorrowTask: string;
}

export function buildEveningReviewMarkdown(input: EveningReviewPayload): string {
  const lines: string[] = [
    `# Итог дня · ${input.dateLabel}`,
    '',
    `- **Дата:** ${input.today}`,
    `- **Режим дня:** ${DAY_MODE_LABELS[input.mode]}`,
    `- **Ритм дня:** ${input.habitsDone} / ${input.habitsTotal}`,
    `- **Японский:** ${input.jpMinutes} мин`,
    `- **Фокус-таймер:** ${input.focusMinutes} мин`,
    `- **Карточки:** ${input.flashCount}`,
  ];
  if (input.shiftsToday > 0) {
    lines.push(`- **Смены сегодня:** ${input.shiftsToday}`);
  }
  lines.push(`- **Открытых задач осталось:** ${input.openTasksCount}`);

  const cleanReflection = input.reflection.trim();
  if (cleanReflection !== '') {
    lines.push('', '## Главное за день', cleanReflection);
  }

  const cleanTomorrow = input.tomorrowTask.trim();
  if (cleanTomorrow !== '') {
    lines.push('', '## 1 главная задача на завтра', `- [ ] ${cleanTomorrow}`);
  }

  return lines.join('\n');
}
