import { describe, expect, it } from 'vitest';
import { JP_LESSONS } from '../../src/data/jp-curriculum';
import { EMPTY_DATA, type UiData } from '../../src/ui/dash/data';
import type { MoneyPort } from '../../src/ui/dash/model';
import { computeJapanReadiness, formatReadinessPct } from '../../src/ui/dash/Pulse';

function makeMoney(
  overrides: Partial<{
    connected: boolean;
    savingsJpy: number;
    debtMinor: number;
    debtLabel: string;
    avgShiftMinor: number;
  }> = {},
): Pick<MoneyPort, 'connected' | 'view'> {
  const connected = overrides.connected ?? true;
  const savingsJpy = overrides.savingsJpy ?? 0;
  const debtMinor = overrides.debtMinor ?? 7_456_400;
  return {
    connected,
    view: {
      balance: {
        cardLabel: '10 000 ₽',
        cardMinor: 1_000_000,
        savingsLabel: `¥${savingsJpy.toLocaleString('ru-RU')}`,
        savingsRubLabel: '0 ₽',
        savingsJpy,
        savingsRubMinor: 0,
        jpyRateMicro: 750_000,
        debtLabel: overrides.debtLabel ?? `${Math.round(debtMinor / 100).toLocaleString('ru-RU')} ₽`,
        debtMinor,
        debtHint: '',
        netLabel: '0 ₽',
        netMinor: 0,
        limitSpentLabel: '0 ₽',
        limitTotalLabel: '30 000 ₽',
        limitMinor: 3_000_000,
        spentMinor: 0,
        limitRatio: 0,
      },
      lastShift: {
        amountText: '5000',
        hoursText: '12',
        avgShiftMinor: overrides.avgShiftMinor ?? 500_000,
      },
      events: [],
      recent: [],
      deadlines: [],
    },
  };
}

describe('Карточка «Готовность к Японии» (Pulse.tsx)', () => {
  it('честно округляет граничные проценты: >0% → минимум 1%, <100% → максимум 99%', () => {
    expect(formatReadinessPct(0)).toBe('0%');
    expect(formatReadinessPct(0.002)).toBe('1%');
    expect(formatReadinessPct(0.5)).toBe('50%');
    expect(formatReadinessPct(0.998)).toBe('99%');
    expect(formatReadinessPct(1)).toBe('100%');
  });

  it('на стартовых данных считает 6 треков до вылета (включая .NET, японский до N3 и вехи m1–m8)', () => {
    const res = computeJapanReadiness(EMPTY_DATA, makeMoney());
    expect(res.overallPct).toBe(0);
    expect(res.overallLabel).toBe('0%');
    expect(res.rows).toHaveLength(6);

    const [coe, debt, jp, dotnet, milestones, packing] = res.rows;
    expect(coe?.detail).toContain('¥0 из ¥2\u00a0000\u00a0000');
    expect(debt?.detail).toContain('74\u00a0564 ₽');
    expect(debt?.detail).toContain('≈ 15 смен');
    expect(jp?.detail).toContain(`ур. 0/${JP_LESSONS.length} · шаг. 0/`);
    expect(jp?.detail).toContain('0/950 ч');
    expect(dotnet?.key).toBe('dotnet');
    expect(dotnet?.detail).toContain('блоки 0/9 · карты 0/');
    expect(milestones?.title).toBe('Вехи до вылета m1–m8');
    expect(milestones?.detail).toContain('0/8 · далее 01:');
    expect(milestones?.deepTarget).toMatchObject({ section: 'projects', subtab: 'milestones' });
    expect(packing?.detail).toContain('0/4 · 2 загранпаспорта');
    expect(packing?.deepTarget).toMatchObject({ kind: 'list', section: 'archive', id: 'list_pack_jp' });
  });

  it('не мигает ложным общим процентом, пока база денег ещё не подключена', () => {
    const res = computeJapanReadiness(EMPTY_DATA, makeMoney({ connected: false }));
    expect(res.overallPct).toBeNull();
    expect(res.overallLabel).toBe('…');
    expect(res.rows[0]?.progress).toBeNull();
    expect(res.rows[1]?.progress).toBeNull();
  });

  it('сохраняет базу 74 564 ₽ при удалении оплаченных строк долга и корректно даёт 100% при 0 ₽', () => {
    // Пользователь удалил оплаченные строки из графика, осталось 37 282 ₽ (ровно половина от 74 564 ₽)
    const halfData: UiData = {
      ...EMPTY_DATA,
      debts: EMPTY_DATA.debts.slice(0, 2),
    };
    const halfRes = computeJapanReadiness(
      halfData,
      makeMoney({ debtMinor: 3_728_200, debtLabel: '37 282 ₽' }),
    );
    expect(halfRes.rows[1]?.progress).toBeCloseTo(0.5, 5);
    expect(halfRes.rows[1]?.rightLabel).toBe('50% ↗');

    // Долг закрыт в 0 ₽ даже при пустом массиве графика
    const zeroRes = computeJapanReadiness(
      { ...EMPTY_DATA, debts: [] },
      makeMoney({ debtMinor: 0, debtLabel: '0 ₽' }),
    );
    expect(zeroRes.rows[1]?.progress).toBe(1);
    expect(zeroRes.rows[1]?.detail).toContain('полностью закрыт ✓');
  });

  it('находит список чемодана при переименовании и не ломает средний % при его удалении', () => {
    const renamed: UiData = {
      ...EMPTY_DATA,
      lists: EMPTY_DATA.lists.map((l) =>
        l.id === 'list_pack_jp'
          ? {
              ...l,
              title: 'Мой чек-лист к вылету',
              items: l.items.map((item, idx) => ({ ...item, done: idx < 2 })),
            }
          : l,
      ),
    };
    const r1 = computeJapanReadiness(renamed, makeMoney());
    expect(r1.rows[5]?.progress).toBe(0.5);
    expect(r1.rows[5]?.detail).toContain('2/4 ·');

    const deleted: UiData = {
      ...EMPTY_DATA,
      lists: EMPTY_DATA.lists.filter((l) => l.id !== 'list_pack_jp'),
    };
    const r2 = computeJapanReadiness(deleted, makeMoney({ debtMinor: 0, savingsJpy: 2_000_000 }));
    expect(r2.rows[5]?.progress).toBeNull();
    // Из 5 оставшихся активных треков 2 закрыты на 100% (CoE и Долг), 3 на 0% -> ровно 40%
    expect(r2.overallPct).toBe(40);
  });

  it('показывает 100% ✓ только когда закрыты все 6 треков до вылета', () => {
    const allJpLessonsDone = Object.fromEntries(
      JP_LESSONS.map((l) => [l.id, { doneAt: '2026-12-13', quizScore: 100 }]),
    );
    const doneData: UiData = {
      ...EMPTY_DATA,
      lessonProgress: allJpLessonsDone,
      jpVocab: { words: 3000, kanji: 600, baseMinutes: 950 * 60 },
      jpStages: EMPTY_DATA.jpStages.map((st) => ({
        ...st,
        steps: st.steps.map((s) => ({ ...s, done: true })),
      })),
      milestones: EMPTY_DATA.milestones.map((m) => ({ ...m, done: true })),
      lists: EMPTY_DATA.lists.map((l) =>
        l.id === 'list_pack_jp'
          ? { ...l, items: l.items.map((i) => ({ ...i, done: true })) }
          : l,
      ),
    };
    const res = computeJapanReadiness(
      doneData,
      makeMoney({ savingsJpy: 2_000_000, debtMinor: 0, debtLabel: '0 ₽' }),
    );
    expect(res.overallPct).toBe(100);
    expect(res.overallLabel).toBe('100% ✓');
    expect(res.rows[2]?.detail).toContain('950/950 ч');
    expect(res.rows[3]?.detail).toContain('закрыта ✓');
  });
});
