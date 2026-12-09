import { describe, expect, it } from 'vitest';
import {
  computeCoeForecast,
  computeJpPaceStatus,
  describeMovementFx,
  formatRuMonthYearLocative,
} from '../../src/domain/forecast';
import type { Account, Movement } from '../../src/domain/types';
import type { Card, FlashDoneLog, HabitItem, HabitLog, Setter, UiData } from '../../src/ui/dash/data';
import { gradeCardSrs } from '../../src/ui/dash/ops';
import { resolveSyncIndicator } from '../../src/ui/shell/AppShell';

const ACCOUNTS: Record<string, Account> = {
  acc_card: {
    id: 'acc_card',
    v: 1,
    u: '2026-12-01T00:00:00.000Z',
    by: 'dev1',
    del: false,
    name: 'Карта',
    kind: 'asset',
    cur: 'RUB',
    opening: 0,
    anchor: null,
    goal: null,
  },
  acc_copilka: {
    id: 'acc_copilka',
    v: 1,
    u: '2026-12-01T00:00:00.000Z',
    by: 'dev1',
    del: false,
    name: 'Копилка',
    kind: 'savings',
    cur: 'JPY',
    opening: 0,
    anchor: null,
    goal: { target: 2_000_000, date: '2028-04-01' },
  },
};

function makeTransfer(overrides: Partial<Movement> & { id: string; day: string }): Movement {
  return {
    v: 1,
    u: '2026-12-08T10:00:00.000Z',
    by: 'dev1',
    del: false,
    kind: 'transfer',
    amt: 15_000_00, // 15 000 ₽
    cur: 'RUB',
    baseAmt: 15_000_00,
    rateMicro: null,
    accountId: 'acc_card',
    toAccountId: 'acc_copilka',
    toAmt: 20_000, // ¥20 000
    category: 'transfer',
    note: 'В копилку',
    refs: {},
    ...overrides,
  };
}

describe('Прогноз цели CoE ¥2 000 000 и описание курсов (forecast.ts)', () => {
  it('форматирует месяц и год в предложном падеже', () => {
    expect(formatRuMonthYearLocative('2028-06-15')).toBe('в июне 2028');
    expect(formatRuMonthYearLocative('2028-03-01')).toBe('в марте 2028');
  });

  it('возвращает achieved, когда ¥2 000 000 уже накоплены', () => {
    const res = computeCoeForecast({
      today: '2026-12-09',
      savingsJpy: 2_050_000,
      movements: {},
      simMonthlySaveRub: 150_000,
      fxRate: 0.75,
    });
    expect(res.basis).toBe('achieved');
    expect(res.remainingJpy).toBe(0);
    expect(res.progressPct).toBe(100);
    expect(res.onTimeForDeparture).toBe(true);
    expect(res.headline).toContain('закрыта');
  });

  it('считает прогноз по фактическому 90-дневному темпу пополнений копилки (игнорируя старые и удалённые)', () => {
    const movements: Record<string, Movement> = {
      m1: makeTransfer({ id: 'm1', day: '2026-10-15', toAmt: 150_000 }),
      m2: makeTransfer({ id: 'm2', day: '2026-11-15', toAmt: 150_000 }),
      m3: makeTransfer({ id: 'm3', day: '2026-12-05', toAmt: 150_000 }),
      // Старше 90 дней — не входит в окно темпа
      old: makeTransfer({ id: 'old', day: '2026-07-01', toAmt: 300_000 }),
      // Удалённая операция — игнорируется
      deleted: makeTransfer({ id: 'deleted', day: '2026-12-01', toAmt: 300_000, del: true }),
    };

    // За 90 дней +¥450 000 -> ¥150 000/мес. Осталось ¥1 500 000 -> ~10 месяцев -> октябрь 2027.
    const res = computeCoeForecast({
      today: '2026-12-09',
      savingsJpy: 500_000,
      movements,
      simMonthlySaveRub: 150_000,
      fxRate: 0.75,
    });

    expect(res.basis).toBe('actual');
    expect(res.actualMonthlyJpy).toBe(150_000);
    expect(res.onTimeForDeparture).toBe(true);
    expect(res.headline).toBe('При текущем темпе цель будет закрыта в октябре 2027');
  });

  it('в фазе гашения долга (0 фактических переводов) считает плановый прогноз после последнего платежа по долгу', () => {
    const res = computeCoeForecast({
      today: '2026-12-09',
      savingsJpy: 0,
      debtMinor: 50_000_00,
      debts: [
        { due: '2027-02-15', amtMinor: 25_000_00, paid: false },
        { due: '2027-04-15', amtMinor: 25_000_00, paid: false },
      ],
      movements: {},
      simMonthlySaveRub: 150_000, // при 0.75 -> ¥200 000/мес -> 10 месяцев от 2027-04-15 -> февраль 2028
      fxRate: 0.75,
    });

    expect(res.basis).toBe('planned');
    expect(res.plannedMonthlyJpy).toBe(200_000);
    expect(res.onTimeForDeparture).toBe(true);
    expect(res.headline).toBe('При плановом темпе цель будет закрыта в феврале 2028');
  });

  it('раскрывает имплицитный курс перевода RUB → JPY и прямой курс JPY в describeMovementFx', () => {
    const tr = makeTransfer({ id: 'tr1', day: '2026-12-09', amt: 15_000_00, toAmt: 20_000 });
    const fxTr = describeMovementFx(tr, ACCOUNTS);
    expect(fxTr.isCrossCurrencyTransfer).toBe(true);
    expect(fxTr.rateBadgeText).toBe('0,75 ₽/¥');
    expect(fxTr.secondaryAmountText).toContain('20');

    const directJpy: Movement = {
      id: 'j1',
      v: 1,
      u: '2026-12-09T10:00:00.000Z',
      by: 'dev1',
      del: false,
      kind: 'in',
      amt: 10_000,
      cur: 'JPY',
      baseAmt: 6_400_00,
      rateMicro: 640_000,
      accountId: 'acc_copilka',
      toAccountId: null,
      toAmt: null,
      category: 'other-income',
      day: '2026-12-09',
      note: 'Кэшбэк в иенах',
      refs: {},
    };
    const fxDirect = describeMovementFx(directJpy, ACCOUNTS);
    expect(fxDirect.isForeignDirect).toBe(true);
    expect(fxDirect.rateBadgeText).toBe('0,64 ₽/¥');
    expect(fxDirect.secondaryAmountText).toContain('6');
  });
});

describe('Трекер темпа японского 0 → 950 ч, индикатор синка и 4-ступенчатый SRS', () => {
  it('определяет статусы отстаю / в графике / с опережением для маршрута 950 ч', () => {
    const behind = computeJpPaceStatus({
      today: '2027-11-01', // половина срока (~475 ч ожидается)
      totalHours: 320,
      avgMinsPerDay14: 40,
    });
    expect(behind.verdict).toBe('behind');
    expect(behind.verdictLabel).toBe('отстаю');
    expect(behind.requiredMinsPerDay).toBeGreaterThan(80);

    const ahead = computeJpPaceStatus({
      today: '2027-11-01',
      totalHours: 540,
      avgMinsPerDay14: 95,
    });
    expect(ahead.verdict).toBe('ahead');
    expect(ahead.verdictLabel).toBe('с опережением');

    const onTrack = computeJpPaceStatus({
      today: '2026-12-09',
      totalHours: 14,
      avgMinsPerDay14: 86,
    });
    expect(onTrack.verdict).toBe('on-track');
    expect(onTrack.verdictLabel).toBe('в графике');
  });

  it('корректно мапит состояния Gist-синка и офлайна в resolveSyncIndicator', () => {
    expect(resolveSyncIndicator('idle', 1_000_000, '', 1_030_000, false).kind).toBe('offline');
    expect(resolveSyncIndicator('off', null, '', 1_030_000, false).kind).toBe('off');
    expect(resolveSyncIndicator('syncing', null, '', 1_030_000, true).kind).toBe('syncing');
    expect(resolveSyncIndicator('pending', null, '', 1_030_000, true).kind).toBe('pending');
    expect(resolveSyncIndicator('error', null, '401 Bad credentials', 1_030_000, true)).toMatchObject({
      kind: 'error',
      detail: 'Ошибка синка: 401 Bad credentials',
    });
    expect(resolveSyncIndicator('idle', 1_000_000, '', 1_010_000, true).kind).toBe('synced');
  });

  it('поддерживает 4 градации SRS (again / hard / good / easy) и отмечает профильную привычку', () => {
    let cards: readonly Card[] = [
      {
        id: 'c_net_1',
        deck: 'net',
        block: 1,
        front: 'Span<T>',
        back: 'ref struct',
        known: false,
        seen: 0,
        box: 1,
        due: null,
      },
    ];
    let flashLog: FlashDoneLog = {};
    let habits: HabitLog = {};
    const habitItems: readonly HabitItem[] = [{ id: 'hb_net', label: 'Карточки .NET' }];

    const set: Setter = (<K extends keyof UiData>(
      key: K,
      updater: UiData[K] | ((prev: UiData[K]) => UiData[K]),
    ): void => {
      const apply = <T,>(prev: T): T =>
        typeof updater === 'function'
          ? (updater as unknown as (p: T) => T)(prev)
          : (updater as unknown as T);
      if (key === 'cards') cards = apply(cards);
      else if (key === 'flashLog') flashLog = apply(flashLog);
      else if (key === 'habits') habits = apply(habits);
    }) as Setter;

    gradeCardSrs(set, 'c_net_1', 'hard', '2026-12-09', habitItems);
    expect(cards[0]).toMatchObject({
      known: true,
      seen: 1,
      box: 1,
      due: '2026-12-10',
      nextReviewAt: '2026-12-10',
    });
    expect(flashLog['2026-12-09']).toBe(1);
    expect(habits['2026-12-09']).toContain('hb_net');

    gradeCardSrs(set, 'c_net_1', 'easy', '2026-12-10', habitItems);
    expect(cards[0]).toMatchObject({
      known: true,
      seen: 2,
      box: 3,
      due: '2026-12-17',
      nextReviewAt: '2026-12-17',
    });

    gradeCardSrs(set, 'c_net_1', 'again', '2026-12-17', habitItems);
    expect(cards[0]).toMatchObject({
      known: false,
      seen: 3,
      box: 0,
      due: '2026-12-17',
      nextReviewAt: '2026-12-17',
    });
  });
});
