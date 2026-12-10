import { describe, expect, it } from 'vitest';
import { rhythmModeForDay } from '../../src/ui/dash/data';
import {
  buildEveningReviewMarkdown,
  dailyFlashGoal,
  dailyJpGoalMinutes,
  resolveDayMode,
} from '../../src/ui/dash/dayMode';

describe('daily rhythm mode', () => {
  const today = '2026-12-04' as const;

  it('uses the automatic shift suggestion if no manual choice exists', () => {
    expect(rhythmModeForDay(today, {}, true)).toBe(true);
    expect(rhythmModeForDay(today, {}, false)).toBe(false);
  });

  it('respects a manually selected mode for that date', () => {
    expect(rhythmModeForDay(today, { [today]: false }, true)).toBe(false);
    expect(rhythmModeForDay(today, { [today]: true }, false)).toBe(true);
  });

  it('does not reuse a mode override from another day', () => {
    expect(rhythmModeForDay(today, { '2026-12-03': true }, false)).toBe(false);
  });

  it('resolves unified dayMode across explicit dayModes, legacy rhythmShiftDays, and shift income', () => {
    expect(resolveDayMode(today, {}, {}, false)).toBe('normal');
    expect(resolveDayMode(today, {}, {}, true)).toBe('shift');
    expect(resolveDayMode(today, {}, { [today]: false }, true)).toBe('normal');
    expect(resolveDayMode(today, { [today]: 'low' }, { [today]: true }, true)).toBe('low');
    expect(dailyFlashGoal('normal')).toBe(10);
    expect(dailyFlashGoal('shift')).toBe(5);
    expect(dailyFlashGoal('low')).toBe(3);
    expect(dailyJpGoalMinutes('low')).toBe(10);
  });

  it('builds a clean markdown note for evening review', () => {
    const md = buildEveningReviewMarkdown({
      today,
      dateLabel: 'Пт, 4 дек',
      mode: 'low',
      habitsDone: 1,
      habitsTotal: 1,
      jpMinutes: 15,
      focusMinutes: 25,
      flashCount: 4,
      shiftsToday: 1,
      openTasksCount: 3,
      reflection: 'Хватило сил на повторы Anki',
      tomorrowTask: 'Закрыть кейс Code Review #4',
    });
    expect(md).toContain('# Итог дня · Пт, 4 дек');
    expect(md).toContain('**Режим дня:** Мало сил');
    expect(md).toContain('**Японский:** 15 мин');
    expect(md).toContain('Хватило сил на повторы Anki');
    expect(md).toContain('- [ ] Закрыть кейс Code Review #4');
  });
});
