import { BASE_CURRENCY, toBaseMinor } from './money';
import type { AppState, Currency, DayKey, Energy, Iso, Item, Meta, RecordId } from './types';

/** Ёмкость дня по уровню энергии, минуты. */
export const CAPACITY_MIN: Readonly<Record<Energy, number>> = { low: 120, mid: 240, high: 360 };
/** Предупреждение о лимите с этой доли. */
export const LIMIT_WARN_RATIO = 0.8;

const BASE_RATE_MICRO = 1_000_000;

const byStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function liveItems(s: AppState): Item[] {
  return Object.values(s.items).filter((i) => !i.del);
}

/** Актуальный курс: запись с наибольшим asOf. Для базовой валюты всегда 1.0. */
export function rateMicroFor(meta: Meta, cur: Currency): number | null {
  if (cur === BASE_CURRENCY) return BASE_RATE_MICRO;
  let best: { asOf: DayKey; rateMicro: number } | null = null;
  for (const r of meta.rates) {
    if (r.cur !== cur) continue;
    if (best === null || r.asOf >= best.asOf) best = r;
  }
  return best?.rateMicro ?? null;
}

/** Задача активна, если её контейнер не архивирован и существует. Без контейнера — тоже активна. */
export function isActiveContainer(s: AppState, id: RecordId | null): boolean {
  if (id === null) return true;
  const c = s.containers[id];
  return c !== undefined && !c.del && c.archivedAt === null;
}

/** Баланс каждого счёта в его валюте: opening + движения. */
export function accountBalances(s: AppState): Map<RecordId, number> {
  const balances = new Map<RecordId, number>();
  for (const a of Object.values(s.accounts)) {
    if (!a.del) balances.set(a.id, a.opening);
  }
  const shift = (id: RecordId | null, delta: number): void => {
    if (id === null) return;
    const current = balances.get(id);
    if (current !== undefined) balances.set(id, current + delta);
  };
  for (const m of Object.values(s.movements)) {
    if (m.del) continue;
    switch (m.kind) {
      case 'in':
        shift(m.accountId, m.amt);
        break;
      case 'out':
        shift(m.accountId, -m.amt);
        break;
      case 'transfer':
        shift(m.accountId, -m.amt);
        shift(m.toAccountId, m.toAmt ?? m.amt);
        break;
      case 'correction':
        shift(m.accountId, m.amt);
        break;
    }
  }
  return balances;
}

export interface Totals {
  /** Общий счёт: активы (kind = asset), RUB minor. */
  operating: number;
  /** Копилка: kind = savings, RUB minor. */
  savings: number;
  /** Долг: положительное число, RUB minor. */
  debt: number;
  /** Чистый баланс = (Общий счёт + Копилка) − Долг. */
  net: number;
  /** Валюты без курса: их суммы не попали в итоги. */
  missingRates: Currency[];
}

export function totals(s: AppState): Totals {
  const balances = accountBalances(s);
  let operating = 0;
  let savings = 0;
  let liabilities = 0;
  const missing = new Set<Currency>();

  for (const a of Object.values(s.accounts)) {
    if (a.del) continue;
    const rate = rateMicroFor(s.meta, a.cur);
    if (rate === null) {
      missing.add(a.cur);
      continue;
    }
    const base = toBaseMinor(balances.get(a.id) ?? 0, a.cur, rate);
    if (a.kind === 'asset') operating += base;
    else if (a.kind === 'savings') savings += base;
    else liabilities += base;
  }

  return {
    operating,
    savings,
    debt: 0 - liabilities,
    net: operating + savings + liabilities,
    missingRates: [...missing],
  };
}

/** Поток за месяц 'YYYY-MM': расходы — kind out, доходы — kind in, в baseAmt. */
export function monthFlow(s: AppState, month: string): { spent: number; income: number } {
  let spent = 0;
  let income = 0;
  for (const m of Object.values(s.movements)) {
    if (m.del || !m.day.startsWith(month)) continue;
    if (m.kind === 'out') spent += m.baseAmt;
    else if (m.kind === 'in') income += m.baseAmt;
  }
  return { spent, income };
}

export interface LimitStatus {
  limit: number;
  spent: number;
  left: number;
  ratio: number;
  warn: boolean;
}

export function limitStatus(s: AppState, month: string): LimitStatus {
  const limit = s.meta.monthlyExpenseLimit;
  const { spent } = monthFlow(s, month);
  const ratio = limit > 0 ? spent / limit : 0;
  return { limit, spent, left: limit - spent, ratio, warn: ratio >= LIMIT_WARN_RATIO };
}

/** Часы до конца карантина. Округление вверх: 40 ч 10 мин → 41 ч. */
export function quarantineLeftHours(item: Item, now: Iso): number {
  if (item.quarantineUntil === null) return 0;
  const ms = Date.parse(item.quarantineUntil) - Date.parse(now);
  return Math.max(0, Math.ceil(ms / 3_600_000));
}

export interface ReviewQueue {
  /** Сколько карточек пора повторить. */
  due: number;
  /** Следующая карточка для показа на главном экране. */
  next: Item | null;
}

export function reviewQueue(s: AppState, today: DayKey): ReviewQueue {
  const due = liveItems(s)
    .filter(
      (i) =>
        i.kind === 'card' &&
        i.srs !== null &&
        i.srs.due <= today &&
        isActiveContainer(s, i.containerId),
    )
    .sort((a, b) => byStr(a.srs?.due ?? '', b.srs?.due ?? '') || byStr(a.id, b.id));
  return { due: due.length, next: due[0] ?? null };
}

export interface TodayContext {
  today: DayKey;
  now: Iso;
  energy: Energy;
}

export interface TodayView {
  main: Item | null;
  next: Item[];
  done: Item[];
  plannedMin: number;
  capacityMin: number;
  inboxCount: number;
  wishesToDecide: Item[];
  review: ReviewQueue;
}

function sortKey(i: Item): string {
  return i.due ?? i.when ?? '9999-12-31';
}

function compareTasks(a: Item, b: Item): number {
  if (a.important !== b.important) return a.important ? -1 : 1;
  return byStr(sortKey(a), sortKey(b)) || byStr(a.id, b.id);
}

function isPlannedFor(i: Item, today: DayKey): boolean {
  return (i.when !== null && i.when <= today) || (i.due !== null && i.due <= today);
}

/**
 * Данные главного экрана «Сегодня».
 * Незакрытые дела с прошлых дней автоматически входят в план (автоперенос).
 */
export function todayView(s: AppState, ctx: TodayContext): TodayView {
  const { today, now, energy } = ctx;
  const items = liveItems(s);

  const planned = items
    .filter(
      (i) =>
        i.kind === 'task' &&
        i.status === 'open' &&
        isActiveContainer(s, i.containerId) &&
        isPlannedFor(i, today),
    )
    .sort(compareTasks);

  return {
    main: planned[0] ?? null,
    next: planned.slice(1, 4),
    done: items.filter((i) => i.kind === 'task' && i.status === 'done' && i.doneDay === today),
    plannedMin: planned.reduce((sum, i) => sum + (i.est ?? 0), 0),
    capacityMin: CAPACITY_MIN[energy],
    inboxCount: items.filter((i) => i.status === 'inbox').length,
    wishesToDecide: items
      .filter(
        (i) =>
          i.kind === 'wish' &&
          i.status === 'open' &&
          i.quarantineUntil !== null &&
          i.quarantineUntil <= now,
      )
      .sort((a, b) => byStr(a.quarantineUntil ?? '', b.quarantineUntil ?? '')),
    review: reviewQueue(s, today),
  };
}