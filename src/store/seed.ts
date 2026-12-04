import {
  SCHEMA_VERSION,
  type Account,
  type AppState,
  type Movement,
} from '../domain/types';
import { nowIso } from '../domain/time';

// Стартовое состояние на 01.12.2026, со скрина. Создаётся один раз при первом открытии.
// Общий счёт: opening подобран так, чтобы баланс был −23 ₽ при записанных движениях.

export function seedState(): AppState {
  const now = nowIso();
  const base = { v: 1, u: now, by: 'seed', del: false } as const;
  const noRefs: Movement['refs'] = {
    rule: undefined,
    item: undefined,
    container: undefined,
    account: undefined,
    movement: undefined,
    stage: undefined,
  };

  const accounts: Record<string, Account> = {
    acc_card: {
      ...base,
      id: 'acc_card',
      name: 'Общий счёт',
      kind: 'asset',
      cur: 'RUB',
      opening: -630_400,
      anchor: null,
      goal: null,
    },
    acc_copilka: {
      ...base,
      id: 'acc_copilka',
      name: 'Копилка Япония',
      kind: 'savings',
      cur: 'JPY',
      opening: 0,
      anchor: null,
      goal: { target: 2_000_000, date: null },
    },
    acc_debt: {
      ...base,
      id: 'acc_debt',
      name: 'Долг Т-Банк',
      kind: 'liability',
      cur: 'RUB',
      opening: -7_456_400,
      anchor: null,
      goal: null,
    },
  };

  const movements: Record<string, Movement> = {
    mov_seed_01: {
      ...base,
      id: 'mov_seed_01',
      kind: 'in',
      amt: 680_000,
      cur: 'RUB',
      baseAmt: 680_000,
      rateMicro: 1_000_000,
      accountId: 'acc_card',
      toAccountId: null,
      toAmt: null,
      category: 'shift',
      day: '2026-11-27',
      note: 'Смена Ozon',
      refs: noRefs,
    },
    mov_seed_02: {
      ...base,
      id: 'mov_seed_02',
      kind: 'out',
      amt: 22_000,
      cur: 'RUB',
      baseAmt: 22_000,
      rateMicro: 1_000_000,
      accountId: 'acc_card',
      toAccountId: null,
      toAmt: null,
      category: 'food-out',
      day: '2026-11-30',
      note: 'Перекус',
      refs: noRefs,
    },
    mov_seed_03: {
      ...base,
      id: 'mov_seed_03',
      kind: 'out',
      amt: 29_900,
      cur: 'RUB',
      baseAmt: 29_900,
      rateMicro: 1_000_000,
      accountId: 'acc_card',
      toAccountId: null,
      toAmt: null,
      category: 'health',
      day: '2026-12-01',
      note: 'Сигареты',
      refs: noRefs,
    },
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      baseCur: 'RUB',
      rates: [{ cur: 'JPY', asOf: '2026-12-01', rateMicro: 750_000 }],
      monthlyExpenseLimit: 1_500_000,
      createdAt: now,
    },
    items: {},
    containers: {},
    rules: {},
    accounts,
    movements,
    events: {},
    docs: {},
  };
}