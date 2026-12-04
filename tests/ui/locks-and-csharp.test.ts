import { describe, expect, it } from 'vitest';
import { tokenizeCSharpLine } from '../../src/ui/dash/csharp';
import { DEFAULT_JP28_PROJECT, DEFAULT_JP_STAGES, EMPTY_DATA } from '../../src/ui/dash/data';
import { computeJpStageLocks, computePlanStageLocks } from '../../src/ui/dash/locks';

describe('Геймификация замков этапов (Мастер-план JP28 и Японский)', () => {
  it('держит Этап 01 открытым, а Этапы 02–08 заблокированными до закрытия предыдущих рубежей', () => {
    const stages = DEFAULT_JP28_PROJECT.stages!;
    const locks = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages, EMPTY_DATA);

    expect(locks['pst_01']?.locked).toBe(false);
    expect(locks['pst_02']?.locked).toBe(true);
    expect(locks['pst_03']?.locked).toBe(true);
    expect(locks['pst_08']?.locked).toBe(true);
  });

  it('разблокирует Этап 02 при ≥75% Этапа 01, а Этап 03 — только при обнулении долга Т-Банка', () => {
    const stages = DEFAULT_JP28_PROJECT.stages!.map((st) => {
      if (st.code === '01' || st.code === '02') {
        return { ...st, steps: st.steps.map((s) => ({ ...s, done: true })) };
      }
      return st;
    });

    const locksWithDebt = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages, EMPTY_DATA);
    expect(locksWithDebt['pst_02']?.locked).toBe(false);
    expect(locksWithDebt['pst_03']?.locked).toBe(true);

    const zeroDebtData = {
      ...EMPTY_DATA,
      debts: EMPTY_DATA.debts.map((d) => ({ ...d, paid: true })),
    };
    const locksDebtPaid = computePlanStageLocks(DEFAULT_JP28_PROJECT.id, stages, zeroDebtData);
    expect(locksDebtPaid['pst_03']?.locked).toBe(false);
  });

  it('поддерживает ручную разблокировку («Открыть досрочно») в JP28 и маршруте 0 → N5 → N4 → N3', () => {
    const jpInitial = computeJpStageLocks(DEFAULT_JP_STAGES, EMPTY_DATA);
    expect(jpInitial['jpst_01']?.locked).toBe(false);
    expect(jpInitial['jpst_02']?.locked).toBe(true);

    const jpOverridden = computeJpStageLocks(DEFAULT_JP_STAGES, {
      ...EMPTY_DATA,
      unlockedStages: ['jp:jpst_02'],
    });
    expect(jpOverridden['jpst_02']?.locked).toBe(false);
    expect(jpOverridden['jpst_02']?.manualOverride).toBe(true);
  });
});

describe('Подсветка синтаксиса C# в Live Code Review', () => {
  it('выделяет ключевые слова, типы, атрибуты и строки без потери исходного текста', () => {
    const line = '[HttpPost("withdraw")] public async Task<IActionResult> Run(decimal amt = 100)';
    const tokens = tokenizeCSharpLine(line);
    expect(tokens.map((t) => t.text).join('')).toBe(line);
    expect(tokens.some((t) => t.kind === 'attr' && t.text.includes('HttpPost'))).toBe(true);
    expect(tokens.some((t) => t.kind === 'keyword' && t.text === 'async')).toBe(true);
    expect(tokens.some((t) => t.kind === 'type' && t.text === 'Task')).toBe(true);
    expect(tokens.some((t) => t.kind === 'type' && t.text === 'decimal')).toBe(true);
    expect(tokens.some((t) => t.kind === 'number' && t.text === '100')).toBe(true);
  });
});
