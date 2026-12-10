import { describe, expect, it } from 'vitest';
import type { Movement } from '../../src/domain/types';
import {
  BASE_DOC_TITLE,
  formatTimerMmSs,
  formatTimerTabTitle,
} from '../../src/ui/dash/focusTimer';
import {
  computeCoeKpiPaceHint,
  computeJpKpiPaceHint,
  computeMonthlyBurnMetrics,
  computeMonthShiftNpdReserveMinor,
  filterMovementsLog,
} from '../../src/ui/dash/paceHint';
import { resolveMidnightRollover } from '../../src/ui/dash/hooks';

function makeMov(overrides: Partial<Movement> & { id: string }): Movement {
  return {
    v: 1,
    u: '2026-12-09T09:00:00.000Z',
    by: 'dev1',
    del: false,
    kind: 'out',
    amt: 35_000, // 350 ₽
    cur: 'RUB',
    baseAmt: 35_000,
    rateMicro: null,
    accountId: 'acc_card',
    toAccountId: null,
    toAmt: null,
    category: 'food-out',
    day: '2026-12-09',
    note: 'Кофе перед парой',
    refs: {},
    ...overrides,
  };
}

describe('Таймер вкладки, прогнозы KPI и фильтр журнала операций', () => {
  it('форматирует обратный отсчёт в заголовке вкладки и возвращает базовый title при остановке', () => {
    expect(formatTimerMmSs(45 * 60_000)).toBe('45:00');
    expect(formatTimerMmSs(61_200)).toBe('01:02');
    expect(formatTimerTabTitle(null, 1_000_000)).toBe(BASE_DOC_TITLE);
    expect(
      formatTimerTabTitle(
        { endsAt: 1_000_000 + 25 * 60_000, totalMs: 25 * 60_000, mode: 'jp' },
        1_000_000,
      ),
    ).toBe(`25:00 · JP — ${BASE_DOC_TITLE}`);
    expect(
      formatTimerTabTitle(
        { endsAt: 1_000_000 + 5_000, totalMs: 25 * 60_000, mode: 'net' },
        1_000_000,
      ),
    ).toBe(`00:05 · .NET — ${BASE_DOC_TITLE}`);
  });

  it('считает компактную строку прогноза CoE ¥2M по факту 90 дней и по плану после долга', () => {
    const achieved = computeCoeKpiPaceHint({
      today: '2026-12-09',
      savingsJpy: 2_000_000,
      debtMinor: 0,
      debts: [],
      movements: {},
      simMonthlySaveRub: 185_000,
      fxRate: 0.75,
    });
    expect(achieved).toBe('порог ¥2M закрыт ✓');

    const planned = computeCoeKpiPaceHint({
      today: '2026-12-09',
      savingsJpy: 0,
      debtMinor: 50_000_00,
      debts: [{ due: '2027-04-15', paid: false }],
      movements: {},
      simMonthlySaveRub: 150_000, // ¥200k/мес -> 10 мес от апр 2027 -> фев 2028
      fxRate: 0.75,
    });
    expect(planned).toBe('по плану ¥2M: фев 2028');

    const actual = computeCoeKpiPaceHint({
      today: '2026-12-09',
      savingsJpy: 500_000,
      debtMinor: 0,
      debts: [],
      movements: {
        t1: makeMov({
          id: 't1',
          kind: 'transfer',
          toAccountId: 'acc_copilka',
          toAmt: 450_000,
          day: '2026-11-20',
          category: 'transfer',
        }),
      },
      simMonthlySaveRub: 150_000,
      fxRate: 0.75,
    });
    expect(actual).toBe('прогноз ¥2M: окт 2027');
  });

  it('считает нужный дневной темп минут до 950 ч к сессии N3', () => {
    const hint = computeJpKpiPaceHint({
      today: '2026-12-09',
      totalHours: 0,
      avgMinsPerDay14: 45,
      targetDay: '2028-07-02',
    });
    expect(hint).toMatch(/^~45 м\/д · к N3 нужно ~\d+ м\/д$/);

    expect(
      computeJpKpiPaceHint({
        today: '2028-06-01',
        totalHours: 955,
        avgMinsPerDay14: 60,
      }),
    ).toContain('закрыт ✓');
  });

  it('фильтрует журнал операций по типу, сумме без неразрывных пробелов и тексту и считает итог', () => {
    const list: readonly Movement[] = [
      makeMov({
        id: 'm_shift',
        kind: 'in',
        category: 'shift',
        amt: 520_000,
        baseAmt: 520_000,
        note: 'Смена Ozon MRFC',
      }),
      makeMov({
        id: 'm_coffee',
        kind: 'out',
        category: 'food-out',
        amt: 35_000,
        baseAmt: 35_000,
        note: 'Кофе',
      }),
      makeMov({
        id: 'm_tr',
        kind: 'transfer',
        category: 'transfer',
        toAccountId: 'acc_copilka',
        amt: 1_500_000,
        baseAmt: 1_500_000,
        toAmt: 20_000,
        note: 'В копилку',
      }),
    ];

    const byDigits = filterMovementsLog(list, 'all', '5200');
    expect(byDigits.isFiltered).toBe(true);
    expect(byDigits.items).toHaveLength(1);
    expect(byDigits.items[0]?.id).toBe('m_shift');
    expect(byDigits.summaryLabel.replace(/[\s\u00a0\u202f]+/g, ' ')).toBe('+5 200 ₽');

    const byOut = filterMovementsLog(list, 'out', '');
    expect(byOut.items).toHaveLength(1);
    expect(byOut.summaryLabel).toContain('\u2212350');

    const byJpyDigits = filterMovementsLog(list, 'transfer', '20000');
    expect(byJpyDigits.items).toHaveLength(1);
    expect(byJpyDigits.items[0]?.id).toBe('m_tr');
  });

  it('автоматически переводит дату через полночь, но сохраняет ручной выбор другой даты', () => {
    expect(resolveMidnightRollover('2026-12-09', '2026-12-09', '2026-12-10')).toBe('2026-12-10');
    expect(resolveMidnightRollover('2026-12-05', '2026-12-09', '2026-12-10')).toBe('2026-12-05');
    expect(resolveMidnightRollover('2026-12-09', '2026-12-09', '2026-12-09')).toBe('2026-12-09');
  });

  it('считает burn-rate, безопасный бюджет на день и резерв 6% НПД со смен месяца', () => {
    const burn = computeMonthlyBurnMetrics('2026-12-10', 1_000_000, 3_000_000);
    expect(burn.dayOfMonth).toBe(10);
    expect(burn.daysInMonth).toBe(31);
    expect(burn.daysLeft).toBe(22);
    expect(burn.burnPerDayMinor).toBe(100_000);
    expect(burn.projectedMinor).toBe(3_100_000);
    expect(burn.overBudget).toBe(true);
    expect(burn.safePerDayMinor).toBe(Math.round(2_000_000 / 22));

    const npd = computeMonthShiftNpdReserveMinor('2026-12-10', {
      s1: makeMov({ id: 's1', kind: 'in', category: 'shift', baseAmt: 500_000, day: '2026-12-04' }),
      s2: makeMov({ id: 's2', kind: 'in', category: 'shift', baseAmt: 500_000, day: '2026-12-09' }),
      old: makeMov({ id: 'old', kind: 'in', category: 'shift', baseAmt: 500_000, day: '2026-11-28' }),
      inc: makeMov({ id: 'inc', kind: 'in', category: 'other-income', baseAmt: 2_000_000, day: '2026-12-05' }),
    });
    expect(npd).toBe(60_000); // 6% от 10 000 ₽ = 600 ₽
  });
});
