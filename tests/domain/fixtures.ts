import {
  SCHEMA_VERSION,
  type Account,
  type AppState,
  type Item,
  type Movement,
  type RecordId,
} from '../../src/domain/types';

export const TODAY = '2026-12-01';
export const NOW = '2026-12-01T09:00:00.000Z';

const base = { v: 1, u: NOW, by: 'me', del: false } as const;

const noRefs: Movement['refs'] = {
  rule: undefined,
  item: undefined,
  container: undefined,
  account: undefined,
  movement: undefined,
  stage: undefined,
};

export const accounts: Record<RecordId, Account> = {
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
    opening: -7_556_400,
    anchor: null,
    goal: null,
  },
};

export const movements: Record<RecordId, Movement> = {
  mov_01: {
    ...base,
    id: 'mov_01',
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
  mov_02: {
    ...base,
    id: 'mov_02',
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
  mov_03: {
    ...base,
    id: 'mov_03',
    kind: 'out',
    amt: 29_900,
    cur: 'RUB',
    baseAmt: 29_900,
    rateMicro: 1_000_000,
    accountId: 'acc_card',
    toAccountId: null,
    toAmt: null,
    category: 'health',
    day: TODAY,
    note: 'Сигареты',
    refs: noRefs,
  },
};

function makeItem(p: Pick<Item, 'id' | 'kind' | 'title'> & Partial<Item>): Item {
  return {
    ...base,
    status: 'open',
    body: '',
    when: null,
    due: null,
    est: null,
    energy: null,
    important: false,
    containerId: null,
    stageId: null,
    tags: [],
    price: null,
    quarantineUntil: null,
    srs: null,
    occurrenceKey: null,
    carried: 0,
    doneDay: null,
    ...p,
  };
}

export const items: Record<RecordId, Item> = {
  itm_01: makeItem({
    id: 'itm_01',
    kind: 'task',
    title: 'Уточнить в Т-Банке сумму досрочного закрытия',
    when: TODAY,
    est: 10,
    energy: 'low',
  }),
  itm_02: makeItem({
    id: 'itm_02',
    kind: 'task',
    title: 'Конспект: Span<T> и Memory<T>',
    est: 25,
    energy: 'mid',
  }),
  itm_03: makeItem({
    id: 'itm_03',
    kind: 'card',
    title: 'Почему Span<T> нельзя положить в поле класса?',
    srs: { box: 1, due: TODAY },
  }),
};

export const state: AppState = {
  schemaVersion: SCHEMA_VERSION,
  meta: {
    baseCur: 'RUB',
    rates: [{ cur: 'JPY', asOf: TODAY, rateMicro: 750_000 }],
    monthlyExpenseLimit: 1_500_000,
    createdAt: NOW,
  },
  items,
  containers: {},
  rules: {},
  accounts,
  movements,
  events: {},
  docs: {},
};