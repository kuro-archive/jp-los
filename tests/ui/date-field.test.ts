import { describe, expect, it } from 'vitest';
import {
  buildCalendarMonthModel,
  formatDateFieldLabel,
} from '../../src/ui/dash/DateField';

describe('DateField — подписи дат и модель мини-календаря', () => {
  it('форматирует Сегодня, Вчера, дату текущего года и дату другого года', () => {
    const today = '2026-12-09';
    expect(formatDateFieldLabel('', today, 'Срок')).toBe('Срок');
    expect(formatDateFieldLabel('2026-12-09', today)).toBe('Сегодня');
    expect(formatDateFieldLabel('2026-12-08', today)).toBe('Вчера');
    expect(formatDateFieldLabel('2026-12-03', today)).toBe('3 дек');
    expect(formatDateFieldLabel('2027-01-15', today)).toBe('15 янв 2027');
  });

  it('строит Пн–Вс сетку месяца, выделяет выбранный день и блокирует даты после max={today}', () => {
    const model = buildCalendarMonthModel({
      viewMonth: '2026-12-01',
      value: '2026-12-05',
      today: '2026-12-09',
      max: '2026-12-09',
    });

    expect(model.monthTitle).toBe('Декабрь 2026');
    expect(model.prevDisabled).toBe(false);
    expect(model.nextDisabled).toBe(true); // январь 2027 > max
    expect(model.cells.length % 7).toBe(0);

    const selected = model.cells.find((c) => c.day === '2026-12-05');
    expect(selected).toMatchObject({
      dayNum: 5,
      inMonth: true,
      isSelected: true,
      disabled: false,
    });

    const todayCell = model.cells.find((c) => c.day === '2026-12-09');
    expect(todayCell).toMatchObject({ isToday: true, disabled: false });

    const tomorrowCell = model.cells.find((c) => c.day === '2026-12-10');
    expect(tomorrowCell).toMatchObject({ disabled: true });
  });
});
