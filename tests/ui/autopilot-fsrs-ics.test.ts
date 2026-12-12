import { describe, expect, it } from 'vitest';
import { DOC_CHECKLIST_SEED, DOC_GROUPS } from '../../src/data/documents';
import {
  computeCashflowRunway,
  reconcileDebtVsSchedule,
} from '../../src/ui/dash/cashflow';
import { DEFAULT_JP28_PROJECT, EMPTY_DATA, type Card, type UiData } from '../../src/ui/dash/data';
import {
  computeReviewForecast7d,
  formatFsrsInterval,
  isLeechCard,
  previewFsrsIntervals,
  resolveFsrsState,
  scheduleFsrs,
} from '../../src/ui/dash/fsrs';
import { buildIcsCalendar } from '../../src/ui/dash/icsExport';
import { computePlanStageLocks } from '../../src/ui/dash/locks';
import type { MoneyPort } from '../../src/ui/dash/model';
import {
  computeNextBestAction,
  computeRiskRadar,
  computeWeeklyAuditMetrics,
} from '../../src/ui/dash/riskRadar';

const TODAY = '2026-06-15';

function makeMockMoney(overrides?: {
  cardMinor?: number;
  debtMinor?: number;
  savingsRubMinor?: number;
  spentMinor?: number;
  limitMinor?: number;
  jpyRateMicro?: number;
}): Pick<MoneyPort, 'connected' | 'view'> {
  const cardMinor = overrides?.cardMinor ?? 1_500_000; // 15 000 ₽
  const debtMinor = overrides?.debtMinor ?? 5_000_000; // 50 000 ₽
  const savingsRubMinor = overrides?.savingsRubMinor ?? 20_000_000; // 200 000 ₽
  const spentMinor = overrides?.spentMinor ?? 1_000_000;
  const limitMinor = overrides?.limitMinor ?? 3_500_000;
  const jpyRateMicro = overrides?.jpyRateMicro ?? 600_000; // 0.6 ₽/¥
  const savingsJpy = Math.round((savingsRubMinor / 100) / (jpyRateMicro / 1_000_000));
  return {
    connected: true,
    view: {
      balance: {
        cardLabel: '15 000 ₽',
        cardMinor,
        savingsLabel: `¥${savingsJpy.toLocaleString('ru-RU')}`,
        savingsRubLabel: '200 000 ₽',
        savingsJpy,
        savingsRubMinor,
        jpyRateMicro,
        debtLabel: '50 000 ₽',
        debtMinor,
        debtHint: '',
        netLabel: '165 000 ₽',
        netMinor: cardMinor + savingsRubMinor - debtMinor,
        limitSpentLabel: '10 000 ₽',
        limitTotalLabel: '35 000 ₽',
        limitMinor,
        spentMinor,
        limitRatio: spentMinor / Math.max(1, limitMinor),
      },
      lastShift: { amountText: '5000', hoursText: '10', avgShiftMinor: 500_000 },
      events: [],
      recent: [],
      deadlines: [],
    },
  };
}

describe('FSRS-lite движок повторений', () => {
  const freshCard: Card = {
    id: 'c_1',
    deck: 'net',
    front: 'Чем Span<T> отличается от Memory<T>?',
    back: 'Span<T> — ref struct на стеке, не может пересекать await.',
    known: false,
    seen: 0,
    box: 0,
    due: TODAY,
  };

  it('мигрирует legacy-карточку без поля fsrs из box и даёт валидные превью интервалов', () => {
    const st = resolveFsrsState(freshCard, TODAY);
    expect(st.reps).toBe(0);
    expect(st.difficulty).toBeGreaterThanOrEqual(1);
    expect(st.difficulty).toBeLessThanOrEqual(10);

    const previews = previewFsrsIntervals(freshCard, TODAY);
    expect(previews).toHaveLength(4);
    const byGrade = Object.fromEntries(previews.map((p) => [p.grade, p.intervalDays]));
    expect(byGrade['again']).toBe(0);
    expect(byGrade['hard']).toBeGreaterThanOrEqual(1);
    expect(byGrade['good']).toBeGreaterThanOrEqual(byGrade['hard']!);
    expect(byGrade['easy']).toBeGreaterThanOrEqual(byGrade['good']!);
    expect(formatFsrsInterval(0)).toBe('сегодня');
    expect(formatFsrsInterval(7)).toBe('7 д');
    expect(formatFsrsInterval(45)).toBe('1.5 мес');
  });

  it('растит стабильность при оценках good/easy и помечает leech после 3 срывов', () => {
    const r1 = scheduleFsrs(freshCard, 'good', TODAY);
    expect(r1.nextIntervalDays).toBeGreaterThanOrEqual(1);
    expect(r1.due > TODAY).toBe(true);
    expect(r1.fsrs.reps).toBe(1);

    let card: Card = { ...freshCard, fsrs: r1.fsrs, due: r1.due, box: r1.box };
    for (let i = 0; i < 3; i++) {
      const fail = scheduleFsrs(card, 'again', r1.due);
      expect(fail.nextIntervalDays).toBe(0);
      card = { ...card, fsrs: fail.fsrs, due: fail.due, box: fail.box };
    }
    expect(card.fsrs?.lapses).toBe(3);
    expect(isLeechCard(card)).toBe(true);
  });

  it('строит 7-дневный прогноз повторений', () => {
    const deck: Card[] = [
      { ...freshCard, id: 'a', due: TODAY },
      { ...freshCard, id: 'b', due: '2026-06-17' },
      { ...freshCard, id: 'c', due: '2026-06-10' }, // просроченная попадает на сегодня
    ];
    const forecast = computeReviewForecast7d(deck, TODAY);
    expect(forecast).toHaveLength(7);
    expect(forecast[0]?.iso).toBe(TODAY);
    expect(forecast[0]?.count).toBe(2);
    expect(forecast[2]?.iso).toBe('2026-06-17');
    expect(forecast[2]?.count).toBe(1);
  });
});

describe('Финансовый радар: Кассовый разрыв и сверка долга', () => {
  it('выявляет дефицит 30д, считает недостающие смены и расхождение графика долгов', () => {
    const debts: UiData['debts'] = [
      { id: 'd1', title: 'Т-Банк платёж #1', deadlineLabel: 'до 25.06.2026', due: '2026-06-25', amtMinor: 2_500_000, paid: false },
      { id: 'd2', title: 'Т-Банк платёж #2', deadlineLabel: 'до 20.07.2026', due: '2026-07-20', amtMinor: 3_500_000, paid: false },
    ];
    const runway30 = computeCashflowRunway({
      today: TODAY,
      cardMinor: 1_000_000, // 10 000 ₽
      avgShiftMinor: 500_000, // 5 000 ₽/смена
      dailyBurnMinor: 100_000, // 1 000 ₽/день
      npdReserveMinor: 100_000,
      debts,
      horizonDays: 30,
    });
    expect(runway30.scheduledDebtsMinor).toBe(2_500_000);
    expect(runway30.shortfallMinor).toBeGreaterThan(0);
    expect(runway30.shiftsNeeded).toBeGreaterThan(0);
    expect(runway30.firstGapDay).not.toBeNull();

    const runway60 = computeCashflowRunway({
      today: TODAY,
      cardMinor: 1_000_000,
      avgShiftMinor: 500_000,
      dailyBurnMinor: 100_000,
      npdReserveMinor: 100_000,
      debts,
      horizonDays: 60,
    });
    expect(runway60.scheduledDebtsMinor).toBe(6_000_000);

    const recon = reconcileDebtVsSchedule(5_000_000, debts);
    expect(recon.scheduleUnpaidMinor).toBe(6_000_000);
    expect(recon.diffMinor).toBe(-1_000_000);
    expect(recon.hasDrift).toBe(true);
  });
});

describe('Автопилот дня, Радар рисков и Недельный аудит', () => {
  it('поднимает критичный риск по ближайшему долгу и выбирает релевантный следующий шаг', () => {
    const data: UiData = {
      ...EMPTY_DATA,
      debts: [
        {
          id: 'd_urg',
          title: 'Платёж Т-Банк',
          deadlineLabel: 'до 18.06.2026',
          due: '2026-06-18',
          amtMinor: 2_000_000,
          paid: false,
        },
      ],
      crm: [
        {
          id: 'crm_1',
          company: 'Acme .NET',
          channel: 'hh',
          salary: '220к',
          stage: 'applied',
          note: '',
          updatedDay: '2026-06-10',
        },
      ],
      docChecklist: DOC_CHECKLIST_SEED,
    };

    const money = makeMockMoney({ cardMinor: 500_000, debtMinor: 2_000_000 });
    const risks = computeRiskRadar({
      today: TODAY,
      nowMs: Date.UTC(2026, 5, 15, 12, 0, 0),
      data,
      money,
      dayMode: 'normal',
    });
    expect(risks.length).toBeGreaterThan(0);
    expect(risks[0]?.severity).toBe('critical');

    const next = computeNextBestAction({ today: TODAY, data, money, dayMode: 'normal', risks });
    expect(next.title.length).toBeGreaterThan(5);
    expect(next.durationMin).toBeGreaterThan(0);

    const audit = computeWeeklyAuditMetrics({
      today: TODAY,
      data,
      money,
      activeRisksCount: risks.length,
    });
    expect(audit.docsTotal).toBe(DOC_CHECKLIST_SEED.length);
    expect(audit.crmStale).toBe(1);
    expect(audit.daysToFlight).toBeGreaterThan(0);
  });
});

describe('Офлайн-экспорт календаря .ics (RFC 5545)', () => {
  it('генерирует валидный VCALENDAR с CRLF, VALUE=DATE, VALARM и экранированием спецсимволов', () => {
    const ics = buildIcsCalendar(
      [
        {
          uid: 'test-win-1',
          title: 'JLPT N5, регистрация; ДВФУ',
          startDate: '2027-03-20',
          endDateInclusive: '2027-03-24',
          description: 'Первая строка\nВторая строка',
          alarmDaysBefore: [14, 2],
        },
      ],
      'JP28 · Тест',
      Date.UTC(2026, 5, 15, 12, 0, 0),
    );

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270320\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20270325\r\n');
    expect(ics).toContain('SUMMARY:JLPT N5\\, регистрация\\; ДВФУ\r\n');
    expect(ics).toContain('DESCRIPTION:Первая строка\\nВторая строка\r\n');
    expect(ics).toContain('TRIGGER:-P14D\r\n');
    expect(ics).toContain('TRIGGER:-P2D\r\n');
  });
});

describe('Пакет документов CoE и синхронизация замков этапов с живым долгом', () => {
  it('содержит все 5 групп CoE и 18 предзаполненных документов с правилами Мира Б', () => {
    expect(DOC_GROUPS).toHaveLength(5);
    expect(DOC_CHECKLIST_SEED.length).toBeGreaterThanOrEqual(18);
    const groupIds = new Set(DOC_GROUPS.map((g) => g.id));
    for (const item of DOC_CHECKLIST_SEED) {
      expect(groupIds.has(item.group)).toBe(true);
      expect(item.title.trim().length).toBeGreaterThan(3);
    }
    expect(DOC_CHECKLIST_SEED.some((d) => d.worldRule === 'world_b')).toBe(true);
  });

  it('удерживает этап 03 Мастер-плана на замке, если живой долг (liveDebtMinor) > 0 даже при отмеченном графике', () => {
    const completedFirstTwo = (DEFAULT_JP28_PROJECT.stages ?? []).map((st) =>
      st.code === '01' || st.code === '02'
        ? { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) }
        : st,
    );
    expect(completedFirstTwo.length).toBeGreaterThan(2);

    const dataWithPaidSchedule: UiData = {
      ...EMPTY_DATA,
      debts: [
        { id: 'd1', title: 'Долг', deadlineLabel: 'до 01.07.2026', due: '2026-07-01', amtMinor: 1_000_000, paid: true },
      ],
    };

    const unlockedWhenBothZero = computePlanStageLocks(
      'proj_jp28_master',
      completedFirstTwo,
      dataWithPaidSchedule,
      0,
    );
    expect(unlockedWhenBothZero['pst_03']?.locked).toBe(false);

    const lockedByLiveLedger = computePlanStageLocks(
      'proj_jp28_master',
      completedFirstTwo,
      dataWithPaidSchedule,
      2_500_000,
    );
    expect(lockedByLiveLedger['pst_03']?.locked).toBe(true);
  });
});
