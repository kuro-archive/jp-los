import { describe, expect, it } from 'vitest';
import { mergeStates } from '../../src/sync/merge';
import { state as base } from '../domain/fixtures';
import type { Account, AppEvent, AppState } from '../../src/domain/types';

function clone(s: AppState): AppState {
  return structuredClone(s);
}

function acc(s: AppState, id: string): Account {
  const a = s.accounts[id];
  if (!a) throw new Error(`нет счёта ${id}`);
  return a;
}

const noRefs: AppEvent['refs'] = {
  rule: undefined,
  item: undefined,
  container: undefined,
  account: undefined,
  movement: undefined,
  stage: undefined,
};

describe('mergeStates: записи', () => {
  it('большая версия побеждает, даже если u у неё раньше', () => {
    const local = clone(base);
    const remote = clone(base);
    local.accounts.acc_card = { ...acc(local, 'acc_card'), v: 3, u: '2026-12-01T10:00:00.000Z', name: 'Локальный' };
    remote.accounts.acc_card = { ...acc(remote, 'acc_card'), v: 2, u: '2026-12-02T10:00:00.000Z', name: 'Удалённый' };
    expect(mergeStates(local, remote).accounts.acc_card?.name).toBe('Локальный');
  });

  it('при равной версии побеждает более поздняя u', () => {
    const local = clone(base);
    const remote = clone(base);
    local.accounts.acc_card = { ...acc(local, 'acc_card'), v: 2, u: '2026-12-01T10:00:00.000Z', name: 'Локальный' };
    remote.accounts.acc_card = { ...acc(remote, 'acc_card'), v: 2, u: '2026-12-02T10:00:00.000Z', name: 'Удалённый' };
    expect(mergeStates(local, remote).accounts.acc_card?.name).toBe('Удалённый');
  });

  it('запись, которой нет локально, попадает в результат', () => {
    const local = clone(base);
    const remote = clone(base);
    remote.movements.mov_remote = {
      ...remote.movements.mov_01!,
      id: 'mov_remote',
      amt: 500_000,
      baseAmt: 500_000,
    };
    expect(mergeStates(local, remote).movements.mov_remote?.amt).toBe(500_000);
  });
});

describe('mergeStates: события и курсы', () => {
  it('события объединяются по id', () => {
    const local = clone(base);
    const remote = clone(base);
    const e1: AppEvent = { id: 'evt_1', t: '2026-12-01T09:00:00.000Z', tz: 'Europe/Moscow', day: '2026-12-01', type: 'shift', refs: noRefs, data: { amt: 500_000 }, by: 'me' };
    const e2: AppEvent = { ...e1, id: 'evt_2', type: 'debt.paid' };
    local.events = { evt_1: e1 };
    remote.events = { evt_2: e2 };
    expect(Object.keys(mergeStates(local, remote).events).sort()).toEqual(['evt_1', 'evt_2']);
  });

  it('курс: побеждает запись с более поздней датой', () => {
    const local = clone(base);
    const remote = clone(base);
    remote.meta = { ...remote.meta, rates: [{ cur: 'JPY', asOf: '2026-12-05', rateMicro: 800_000 }] };
    const jpy = mergeStates(local, remote).meta.rates.find((r) => r.cur === 'JPY');
    expect(jpy?.rateMicro).toBe(800_000);
  });
});