import { isCurrency } from '../domain/money';
import { makeDay } from '../domain/time';
import {
  CATEGORY_TITLES,
  SCHEMA_VERSION,
  type Account,
  type AccountKind,
  type AppEvent,
  type AppState,
  type CategoryId,
  type Container,
  type ContainerKind,
  type ContainerView,
  type Currency,
  type DayKey,
  type DocRecord,
  type Energy,
  type EventData,
  type EventType,
  type FieldDef,
  type Item,
  type ItemKind,
  type ItemStatus,
  type Meta,
  type Movement,
  type MovementKind,
  type RateRecord,
  type RecordId,
  type Refs,
  type Rule,
  type RuleTemplate,
  type Schedule,
  type Stage,
  type Versioned,
} from '../domain/types';
import { isValidKnownDocData } from './docValidators';

/* Приведение и строгая валидация снимка состояния (из Gist, из файла копии, из приватного профиля).
 * Схема 1 содержала только деньги: её дополняем пустым docs, ничего не теряя. */

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MiB

const SECTIONS = ['meta', 'items', 'containers', 'rules', 'accounts', 'movements', 'events'] as const;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ITEM_KINDS = new Set<ItemKind>(['task', 'note', 'card', 'entry', 'wish']);
const ITEM_STATUSES = new Set<ItemStatus>(['inbox', 'open', 'done', 'dropped', 'later']);
const ENERGIES = new Set<Energy>(['low', 'mid', 'high']);
const CONTAINER_KINDS = new Set<ContainerKind>(['project', 'deck', 'counter', 'list']);
const CONTAINER_VIEWS = new Set<ContainerView>(['list', 'cards', 'table']);
const FIELD_TYPES = new Set<FieldDef['type']>(['text', 'number', 'date', 'select']);
const ACCOUNT_KINDS = new Set<AccountKind>(['asset', 'savings', 'liability']);
const MOVEMENT_KINDS = new Set<MovementKind>(['in', 'out', 'transfer', 'correction']);
const EVENT_TYPES = new Set<EventType>([
  'shift',
  'expense',
  'income',
  'transfer',
  'correction',
  'debt.paid',
  'reconcile',
  'item.created',
  'item.done',
  'item.postponed',
  'item.dropped',
  'focus.session',
  'review',
  'wish.bought',
  'wish.saved',
  'rule.materialized',
  'captured.converted',
  'sync.overwritten',
]);
const REF_KEYS = new Set<keyof Refs>(['rule', 'item', 'container', 'account', 'movement', 'stage']);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isSafeInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

function isValidDayKey(v: unknown): v is DayKey {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  return makeDay(Number(m[1]), Number(m[2]), Number(m[3])) === v;
}

function isValidIso(v: unknown): v is string {
  return isNonEmptyStr(v) && !Number.isNaN(Date.parse(v));
}

function isCategoryId(v: unknown): v is CategoryId {
  return typeof v === 'string' && Object.hasOwn(CATEGORY_TITLES, v);
}

export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaError';
  }
}

/** Безопасный разбор JSON с проверкой предельного размера входных данных. */
export function parseJsonWithLimit(
  rawText: string,
  source: string,
  maxBytes: number = MAX_IMPORT_BYTES,
): unknown {
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    throw new SchemaError(
      `${source}: размер файла (${Math.ceil(byteLength / (1024 * 1024))} МБ) превышает лимит ${Math.floor(maxBytes / (1024 * 1024))} МБ`,
    );
  }
  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new SchemaError(`${source}: некорректный JSON`);
  }
}

function assertSafeKey(key: string, source: string, section: string): void {
  if (DANGEROUS_KEYS.has(key) || key.length === 0) {
    throw new SchemaError(`${source}: недопустимый ключ записи "${key}" в разделе ${section}`);
  }
}

function safeDict<T>(): Record<RecordId, T> {
  return Object.create(null) as Record<RecordId, T>;
}

function toPlainDict<T>(dict: Record<RecordId, T>): Record<RecordId, T> {
  const out: Record<RecordId, T> = {};
  for (const [k, v] of Object.entries(dict)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function validateVersioned(
  raw: unknown,
  expectedId: string,
  source: string,
  section: string,
): Record<string, unknown> & Versioned {
  if (!isObj(raw)) {
    throw new SchemaError(`${source}: запись ${section}.${expectedId} должна быть объектом`);
  }
  if (raw['id'] !== expectedId) {
    throw new SchemaError(`${source}: id записи ${section}.${expectedId} не совпадает с ключом`);
  }
  if (!isSafeInt(raw['v']) || raw['v'] < 1) {
    throw new SchemaError(`${source}: некорректная версия v у ${section}.${expectedId}`);
  }
  if (!isValidIso(raw['u'])) {
    throw new SchemaError(`${source}: некорректное время u у ${section}.${expectedId}`);
  }
  if (typeof raw['by'] !== 'string') {
    throw new SchemaError(`${source}: некорректный автор by у ${section}.${expectedId}`);
  }
  if (typeof raw['del'] !== 'boolean') {
    throw new SchemaError(`${source}: некорректный флаг del у ${section}.${expectedId}`);
  }
  return raw as Record<string, unknown> & Versioned;
}

function validateRefs(raw: unknown, source: string, path: string): Refs {
  if (!isObj(raw)) {
    throw new SchemaError(`${source}: поле refs у ${path} должно быть объектом`);
  }
  const refs: Refs = {};
  for (const [k, v] of Object.entries(raw)) {
    if (DANGEROUS_KEYS.has(k)) {
      throw new SchemaError(`${source}: недопустимый ключ refs.${k} у ${path}`);
    }
    if (v === undefined) continue;
    if (!REF_KEYS.has(k as keyof Refs) || typeof v !== 'string') {
      throw new SchemaError(`${source}: некорректная ссылка refs.${k} у ${path}`);
    }
    refs[k as keyof Refs] = v;
  }
  return refs;
}

function validateMeta(raw: unknown, source: string): Meta {
  if (!isObj(raw)) throw new SchemaError(`${source}: раздел meta должен быть объектом`);
  if (raw['baseCur'] !== 'RUB') {
    throw new SchemaError(`${source}: неподдерживаемая базовая валюта meta.baseCur`);
  }
  if (!isSafeInt(raw['monthlyExpenseLimit']) || raw['monthlyExpenseLimit'] < 0) {
    throw new SchemaError(`${source}: некорректный лимит meta.monthlyExpenseLimit`);
  }
  if (!isValidIso(raw['createdAt'])) {
    throw new SchemaError(`${source}: некорректная дата meta.createdAt`);
  }
  if (raw['u'] !== undefined && !isValidIso(raw['u'])) {
    throw new SchemaError(`${source}: некорректная дата meta.u`);
  }
  if (raw['eventsClearedAt'] !== undefined && !isValidIso(raw['eventsClearedAt'])) {
    throw new SchemaError(`${source}: некорректная дата meta.eventsClearedAt`);
  }
  if (!Array.isArray(raw['rates'])) {
    throw new SchemaError(`${source}: meta.rates должен быть массивом`);
  }
  const rates: RateRecord[] = [];
  for (let i = 0; i < raw['rates'].length; i++) {
    const r = raw['rates'][i];
    if (!isObj(r)) throw new SchemaError(`${source}: meta.rates[${i}] должен быть объектом`);
    const cur = r['cur'];
    if (typeof cur !== 'string' || !isCurrency(cur) || cur === 'RUB') {
      throw new SchemaError(`${source}: некорректная валюта в meta.rates[${i}]`);
    }
    if (!isValidDayKey(r['asOf'])) {
      throw new SchemaError(`${source}: некорректная дата asOf в meta.rates[${i}]`);
    }
    if (!isSafeInt(r['rateMicro']) || r['rateMicro'] <= 0) {
      throw new SchemaError(`${source}: некорректный курс rateMicro в meta.rates[${i}]`);
    }
    rates.push({ cur, asOf: r['asOf'], rateMicro: r['rateMicro'] });
  }
  return {
    baseCur: 'RUB',
    rates,
    monthlyExpenseLimit: raw['monthlyExpenseLimit'],
    createdAt: raw['createdAt'],
    ...(raw['u'] !== undefined ? { u: raw['u'] } : {}),
    ...(raw['eventsClearedAt'] !== undefined ? { eventsClearedAt: raw['eventsClearedAt'] } : {}),
  };
}

function validateAccounts(raw: Record<string, unknown>, source: string): Record<RecordId, Account> {
  const out = safeDict<Account>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'accounts');
    const r = validateVersioned(value, id, source, 'accounts');
    if (typeof r['name'] !== 'string') {
      throw new SchemaError(`${source}: некорректное имя счёта accounts.${id}`);
    }
    if (typeof r['kind'] !== 'string' || !ACCOUNT_KINDS.has(r['kind'] as AccountKind)) {
      throw new SchemaError(`${source}: некорректный тип счёта accounts.${id}`);
    }
    if (typeof r['cur'] !== 'string' || !isCurrency(r['cur'])) {
      throw new SchemaError(`${source}: некорректная валюта счёта accounts.${id}`);
    }
    if (!isSafeInt(r['opening'])) {
      throw new SchemaError(`${source}: некорректный стартовый баланс accounts.${id}`);
    }
    let anchor: Account['anchor'] = null;
    if (r['anchor'] !== null) {
      if (!isObj(r['anchor']) || !isValidDayKey(r['anchor']['day']) || !isSafeInt(r['anchor']['amt'])) {
        throw new SchemaError(`${source}: некорректный anchor у accounts.${id}`);
      }
      anchor = { day: r['anchor']['day'], amt: r['anchor']['amt'] };
    }
    let goal: Account['goal'] = null;
    if (r['goal'] !== null) {
      if (
        !isObj(r['goal']) ||
        !isSafeInt(r['goal']['target']) ||
        (r['goal']['date'] !== null && !isValidDayKey(r['goal']['date']))
      ) {
        throw new SchemaError(`${source}: некорректная цель goal у accounts.${id}`);
      }
      goal = { target: r['goal']['target'], date: r['goal']['date'] };
    }
    out[id] = {
      id: r.id,
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
      name: r['name'],
      kind: r['kind'] as AccountKind,
      cur: r['cur'] as Currency,
      opening: r['opening'],
      anchor,
      goal,
    };
  }
  return toPlainDict(out);
}

function validateMovements(
  raw: Record<string, unknown>,
  accounts: Record<RecordId, Account>,
  source: string,
): Record<RecordId, Movement> {
  const out = safeDict<Movement>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'movements');
    const r = validateVersioned(value, id, source, 'movements');
    const kind = r['kind'];
    if (typeof kind !== 'string' || !MOVEMENT_KINDS.has(kind as MovementKind)) {
      throw new SchemaError(`${source}: некорректный тип операции movements.${id}`);
    }
    const amt = r['amt'];
    if (!isSafeInt(amt) || (kind !== 'correction' && amt < 0)) {
      throw new SchemaError(`${source}: некорректная сумма amt у movements.${id}`);
    }
    const cur = r['cur'];
    if (typeof cur !== 'string' || !isCurrency(cur)) {
      throw new SchemaError(`${source}: некорректная валюта cur у movements.${id}`);
    }
    const baseAmt = r['baseAmt'];
    if (!isSafeInt(baseAmt)) {
      throw new SchemaError(`${source}: некорректная базовая сумма baseAmt у movements.${id}`);
    }
    const rateMicro = r['rateMicro'];
    if (rateMicro !== null && (!isSafeInt(rateMicro) || rateMicro <= 0)) {
      throw new SchemaError(`${source}: некорректный курс rateMicro у movements.${id}`);
    }
    const accountId = r['accountId'];
    if (!isNonEmptyStr(accountId) || !Object.hasOwn(accounts, accountId)) {
      throw new SchemaError(
        `${source}: операция movements.${id} ссылается на несуществующий счёт "${String(accountId)}"`,
      );
    }
    const toAccountId = r['toAccountId'];
    if (toAccountId !== null) {
      if (!isNonEmptyStr(toAccountId) || !Object.hasOwn(accounts, toAccountId)) {
        throw new SchemaError(
          `${source}: операция movements.${id} ссылается на несуществующий счёт назначения "${String(toAccountId)}"`,
        );
      }
    } else if (kind === 'transfer' && !r.del) {
      throw new SchemaError(`${source}: перевод movements.${id} не содержит toAccountId`);
    }
    const toAmt = r['toAmt'];
    if (toAmt !== null && (!isSafeInt(toAmt) || toAmt < 0)) {
      throw new SchemaError(`${source}: некорректная сумма зачисления toAmt у movements.${id}`);
    }
    if (!isCategoryId(r['category'])) {
      throw new SchemaError(`${source}: некорректная категория у movements.${id}`);
    }
    if (!isValidDayKey(r['day'])) {
      throw new SchemaError(`${source}: некорректная дата day у movements.${id}`);
    }
    if (typeof r['note'] !== 'string') {
      throw new SchemaError(`${source}: некорректная заметка note у movements.${id}`);
    }
    const refs = validateRefs(r['refs'], source, `movements.${id}`);
    out[id] = {
      id: r.id,
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
      kind: kind as MovementKind,
      amt,
      cur,
      baseAmt,
      rateMicro,
      accountId,
      toAccountId,
      toAmt,
      category: r['category'],
      day: r['day'],
      note: r['note'],
      refs,
    };
  }
  return toPlainDict(out);
}

function validateItems(raw: Record<string, unknown>, source: string): Record<RecordId, Item> {
  const out = safeDict<Item>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'items');
    const r = validateVersioned(value, id, source, 'items');
    if (typeof r['kind'] !== 'string' || !ITEM_KINDS.has(r['kind'] as ItemKind)) {
      throw new SchemaError(`${source}: некорректный kind у items.${id}`);
    }
    if (typeof r['status'] !== 'string' || !ITEM_STATUSES.has(r['status'] as ItemStatus)) {
      throw new SchemaError(`${source}: некорректный status у items.${id}`);
    }
    if (typeof r['title'] !== 'string' || typeof r['body'] !== 'string') {
      throw new SchemaError(`${source}: некорректный заголовок/текст у items.${id}`);
    }
    if (r['when'] !== null && !isValidDayKey(r['when'])) {
      throw new SchemaError(`${source}: некорректная дата when у items.${id}`);
    }
    if (r['due'] !== null && !isValidDayKey(r['due'])) {
      throw new SchemaError(`${source}: некорректная дата due у items.${id}`);
    }
    if (r['est'] !== null && (!isSafeInt(r['est']) || r['est'] < 0)) {
      throw new SchemaError(`${source}: некорректная оценка est у items.${id}`);
    }
    if (r['energy'] !== null && (typeof r['energy'] !== 'string' || !ENERGIES.has(r['energy'] as Energy))) {
      throw new SchemaError(`${source}: некорректное поле energy у items.${id}`);
    }
    if (typeof r['important'] !== 'boolean') {
      throw new SchemaError(`${source}: некорректный флаг important у items.${id}`);
    }
    if (r['containerId'] !== null && typeof r['containerId'] !== 'string') {
      throw new SchemaError(`${source}: некорректный containerId у items.${id}`);
    }
    if (r['stageId'] !== null && typeof r['stageId'] !== 'string') {
      throw new SchemaError(`${source}: некорректный stageId у items.${id}`);
    }
    if (!Array.isArray(r['tags']) || !r['tags'].every((t) => typeof t === 'string')) {
      throw new SchemaError(`${source}: некорректные tags у items.${id}`);
    }
    let price: Item['price'] = null;
    if (r['price'] !== null) {
      if (
        !isObj(r['price']) ||
        !isSafeInt(r['price']['amt']) ||
        typeof r['price']['cur'] !== 'string' ||
        !isCurrency(r['price']['cur'])
      ) {
        throw new SchemaError(`${source}: некорректная цена price у items.${id}`);
      }
      price = { amt: r['price']['amt'], cur: r['price']['cur'] };
    }
    if (r['quarantineUntil'] !== null && !isValidIso(r['quarantineUntil'])) {
      throw new SchemaError(`${source}: некорректная дата quarantineUntil у items.${id}`);
    }
    let srs: Item['srs'] = null;
    if (r['srs'] !== null) {
      if (!isObj(r['srs']) || !isSafeInt(r['srs']['box']) || !isValidDayKey(r['srs']['due'])) {
        throw new SchemaError(`${source}: некорректное поле srs у items.${id}`);
      }
      srs = { box: r['srs']['box'], due: r['srs']['due'] };
    }
    if (r['occurrenceKey'] !== null && typeof r['occurrenceKey'] !== 'string') {
      throw new SchemaError(`${source}: некорректный occurrenceKey у items.${id}`);
    }
    if (!isSafeInt(r['carried']) || r['carried'] < 0) {
      throw new SchemaError(`${source}: некорректное поле carried у items.${id}`);
    }
    if (r['doneDay'] !== null && !isValidDayKey(r['doneDay'])) {
      throw new SchemaError(`${source}: некорректная дата doneDay у items.${id}`);
    }
    out[id] = {
      id: r.id,
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
      kind: r['kind'] as ItemKind,
      status: r['status'] as ItemStatus,
      title: r['title'],
      body: r['body'],
      when: r['when'],
      due: r['due'],
      est: r['est'],
      energy: r['energy'] as Energy | null,
      important: r['important'],
      containerId: r['containerId'],
      stageId: r['stageId'],
      tags: [...(r['tags'] as string[])],
      price,
      quarantineUntil: r['quarantineUntil'],
      srs,
      occurrenceKey: r['occurrenceKey'],
      carried: r['carried'],
      doneDay: r['doneDay'],
    };
  }
  return toPlainDict(out);
}

function validateContainers(
  raw: Record<string, unknown>,
  source: string,
): Record<RecordId, Container> {
  const out = safeDict<Container>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'containers');
    const r = validateVersioned(value, id, source, 'containers');
    if (typeof r['kind'] !== 'string' || !CONTAINER_KINDS.has(r['kind'] as ContainerKind)) {
      throw new SchemaError(`${source}: некорректный kind у containers.${id}`);
    }
    if (typeof r['title'] !== 'string') {
      throw new SchemaError(`${source}: некорректный title у containers.${id}`);
    }
    if (r['tag'] !== null && typeof r['tag'] !== 'string') {
      throw new SchemaError(`${source}: некорректный tag у containers.${id}`);
    }
    if (typeof r['view'] !== 'string' || !CONTAINER_VIEWS.has(r['view'] as ContainerView)) {
      throw new SchemaError(`${source}: некорректный view у containers.${id}`);
    }
    if (!Array.isArray(r['stages'])) {
      throw new SchemaError(`${source}: stages должен быть массивом у containers.${id}`);
    }
    const stages: Stage[] = [];
    for (const st of r['stages']) {
      if (
        !isObj(st) ||
        !isNonEmptyStr(st['id']) ||
        typeof st['title'] !== 'string' ||
        (st['due'] !== null && !isValidDayKey(st['due'])) ||
        typeof st['done'] !== 'boolean'
      ) {
        throw new SchemaError(`${source}: некорректный этап stage у containers.${id}`);
      }
      stages.push({ id: st['id'], title: st['title'], due: st['due'], done: st['done'] });
    }
    if (!Array.isArray(r['schema'])) {
      throw new SchemaError(`${source}: schema должен быть массивом у containers.${id}`);
    }
    const schema: FieldDef[] = [];
    for (const fd of r['schema']) {
      if (
        !isObj(fd) ||
        typeof fd['key'] !== 'string' ||
        typeof fd['title'] !== 'string' ||
        typeof fd['type'] !== 'string' ||
        !FIELD_TYPES.has(fd['type'] as FieldDef['type']) ||
        !Array.isArray(fd['options']) ||
        !fd['options'].every((o) => typeof o === 'string')
      ) {
        throw new SchemaError(`${source}: некорректное определение поля у containers.${id}`);
      }
      schema.push({
        key: fd['key'],
        title: fd['title'],
        type: fd['type'] as FieldDef['type'],
        options: [...(fd['options'] as string[])],
      });
    }
    if (r['unit'] !== null && typeof r['unit'] !== 'string') {
      throw new SchemaError(`${source}: некорректное поле unit у containers.${id}`);
    }
    if (r['goal'] !== null && !isSafeInt(r['goal'])) {
      throw new SchemaError(`${source}: некорректное поле goal у containers.${id}`);
    }
    if (r['archivedAt'] !== null && !isValidIso(r['archivedAt'])) {
      throw new SchemaError(`${source}: некорректная дата archivedAt у containers.${id}`);
    }
    out[id] = {
      id: r.id,
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
      kind: r['kind'] as ContainerKind,
      title: r['title'],
      tag: r['tag'],
      view: r['view'] as ContainerView,
      stages,
      schema,
      unit: r['unit'],
      goal: r['goal'],
      archivedAt: r['archivedAt'],
    };
  }
  return toPlainDict(out);
}

function validateSchedule(raw: unknown, source: string, id: string): Schedule {
  if (!isObj(raw) || typeof raw['kind'] !== 'string') {
    throw new SchemaError(`${source}: некорректное расписание schedule у rules.${id}`);
  }
  switch (raw['kind']) {
    case 'interval':
      if (!isSafeInt(raw['everyDays']) || raw['everyDays'] <= 0 || !isValidDayKey(raw['anchor'])) {
        throw new SchemaError(`${source}: некорректное interval-расписание у rules.${id}`);
      }
      return { kind: 'interval', everyDays: raw['everyDays'], anchor: raw['anchor'] };
    case 'weekly':
      if (
        !Array.isArray(raw['weekdays']) ||
        !raw['weekdays'].every((w) => isSafeInt(w) && w >= 1 && w <= 7)
      ) {
        throw new SchemaError(`${source}: некорректное weekly-расписание у rules.${id}`);
      }
      return { kind: 'weekly', weekdays: [...(raw['weekdays'] as number[])] };
    case 'monthly':
      if (!isSafeInt(raw['day']) || raw['day'] < 1 || raw['day'] > 31) {
        throw new SchemaError(`${source}: некорректное monthly-расписание у rules.${id}`);
      }
      return { kind: 'monthly', day: raw['day'] };
    case 'cycle':
      if (
        !isSafeInt(raw['on']) ||
        raw['on'] <= 0 ||
        !isSafeInt(raw['off']) ||
        raw['off'] <= 0 ||
        !isValidDayKey(raw['anchor'])
      ) {
        throw new SchemaError(`${source}: некорректное cycle-расписание у rules.${id}`);
      }
      return { kind: 'cycle', on: raw['on'], off: raw['off'], anchor: raw['anchor'] };
    default:
      throw new SchemaError(`${source}: неизвестный тип schedule у rules.${id}`);
  }
}

function validateRuleTemplate(
  raw: unknown,
  accounts: Record<RecordId, Account>,
  source: string,
  id: string,
): RuleTemplate {
  if (!isObj(raw)) {
    throw new SchemaError(`${source}: некорректный template у rules.${id}`);
  }
  if (raw['make'] === 'item') {
    if (
      typeof raw['itemKind'] !== 'string' ||
      !ITEM_KINDS.has(raw['itemKind'] as ItemKind) ||
      typeof raw['title'] !== 'string' ||
      (raw['containerId'] !== null && typeof raw['containerId'] !== 'string') ||
      (raw['est'] !== null && (!isSafeInt(raw['est']) || raw['est'] < 0))
    ) {
      throw new SchemaError(`${source}: некорректный item-template у rules.${id}`);
    }
    return {
      make: 'item',
      itemKind: raw['itemKind'] as ItemKind,
      title: raw['title'],
      containerId: raw['containerId'],
      est: raw['est'],
    };
  }
  if (raw['make'] === 'movement') {
    const kind = raw['kind'];
    if (kind !== 'out' && kind !== 'in' && kind !== 'transfer') {
      throw new SchemaError(`${source}: некорректный movement-template kind у rules.${id}`);
    }
    if (
      !isSafeInt(raw['amt']) ||
      raw['amt'] <= 0 ||
      typeof raw['cur'] !== 'string' ||
      !isCurrency(raw['cur']) ||
      !isNonEmptyStr(raw['accountId']) ||
      !Object.hasOwn(accounts, raw['accountId']) ||
      (raw['toAccountId'] !== null &&
        (!isNonEmptyStr(raw['toAccountId']) || !Object.hasOwn(accounts, raw['toAccountId']))) ||
      (raw['toAmt'] !== null && (!isSafeInt(raw['toAmt']) || raw['toAmt'] <= 0)) ||
      !isCategoryId(raw['category'])
    ) {
      throw new SchemaError(`${source}: некорректный movement-template у rules.${id}`);
    }
    return {
      make: 'movement',
      kind,
      amt: raw['amt'],
      cur: raw['cur'],
      accountId: raw['accountId'],
      toAccountId: raw['toAccountId'],
      toAmt: raw['toAmt'],
      category: raw['category'],
    };
  }
  throw new SchemaError(`${source}: неизвестный make в template у rules.${id}`);
}

function validateRules(
  raw: Record<string, unknown>,
  accounts: Record<RecordId, Account>,
  source: string,
): Record<RecordId, Rule> {
  const out = safeDict<Rule>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'rules');
    const r = validateVersioned(value, id, source, 'rules');
    const schedule = validateSchedule(r['schedule'], source, id);
    if (!isSafeInt(r['leadDays']) || r['leadDays'] < 0) {
      throw new SchemaError(`${source}: некорректное поле leadDays у rules.${id}`);
    }
    const template = validateRuleTemplate(r['template'], accounts, source, id);
    if (r['next'] !== null && !isValidDayKey(r['next'])) {
      throw new SchemaError(`${source}: некорректная дата next у rules.${id}`);
    }
    out[id] = {
      id: r.id,
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
      schedule,
      leadDays: r['leadDays'],
      template,
      next: r['next'],
    };
  }
  return toPlainDict(out);
}

function validateEvents(raw: Record<string, unknown>, source: string): Record<RecordId, AppEvent> {
  const out = safeDict<AppEvent>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'events');
    if (!isObj(value)) {
      throw new SchemaError(`${source}: запись events.${id} должна быть объектом`);
    }
    if (value['id'] !== id) {
      throw new SchemaError(`${source}: id события events.${id} не совпадает с ключом`);
    }
    if (!isValidIso(value['t'])) {
      throw new SchemaError(`${source}: некорректное время t у events.${id}`);
    }
    if (typeof value['tz'] !== 'string') {
      throw new SchemaError(`${source}: некорректный часовой пояс tz у events.${id}`);
    }
    if (!isValidDayKey(value['day'])) {
      throw new SchemaError(`${source}: некорректная дата day у events.${id}`);
    }
    if (typeof value['type'] !== 'string' || !EVENT_TYPES.has(value['type'] as EventType)) {
      throw new SchemaError(`${source}: некорректный тип события у events.${id}`);
    }
    const refs = validateRefs(value['refs'], source, `events.${id}`);
    if (!isObj(value['data'])) {
      throw new SchemaError(`${source}: поле data у events.${id} должно быть объектом`);
    }
    const data: EventData = {};
    for (const [k, v] of Object.entries(value['data'])) {
      if (DANGEROUS_KEYS.has(k)) {
        throw new SchemaError(`${source}: недопустимый ключ data.${k} у events.${id}`);
      }
      if (
        v !== null &&
        typeof v !== 'string' &&
        typeof v !== 'boolean' &&
        !(typeof v === 'number' && Number.isFinite(v))
      ) {
        throw new SchemaError(`${source}: некорректное значение data.${k} у events.${id}`);
      }
      Object.defineProperty(data, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (typeof value['by'] !== 'string') {
      throw new SchemaError(`${source}: некорректный автор by у events.${id}`);
    }
    out[id] = {
      id,
      t: value['t'],
      tz: value['tz'],
      day: value['day'],
      type: value['type'] as EventType,
      refs,
      data,
      by: value['by'],
    };
  }
  return toPlainDict(out);
}

function validateDocs(raw: unknown, source: string): Record<RecordId, DocRecord> {
  if (raw === undefined) return {};
  if (!isObj(raw)) throw new SchemaError(`${source}: раздел docs должен быть объектом`);
  const out = safeDict<DocRecord>();
  for (const [id, value] of Object.entries(raw)) {
    assertSafeKey(id, source, 'docs');
    const r = validateVersioned(value, id, source, 'docs');
    if (!isNonEmptyStr(r['col']) || !('data' in r)) {
      throw new SchemaError(`${source}: некорректный документ docs.${id}`);
    }
    const order = r['o'] === undefined ? 0 : r['o'];
    if (typeof order !== 'number' || !Number.isFinite(order)) {
      throw new SchemaError(`${source}: некорректный порядок o у docs.${id}`);
    }
    // Известные коллекции проходят строгую проверку структуры; неизвестные сохраняются без потерь.
    // Битый payload не валит весь импорт/синк: запись сохраняется без потерь,
    // а readList/readOne в UI отфильтруют её guard-функцией.
    if (!r.del && !isValidKnownDocData(r['col'], r['data'])) {
      console.warn(`${source}: повреждённые данные в коллекции ${r['col']} (docs.${id}) — пропущены в UI`);
    }
    out[id] = {
      id: r.id,
      col: r['col'],
      o: order,
      data: r['data'],
      v: r.v,
      u: r.u,
      by: r.by,
      del: r.del,
    };
  }
  return toPlainDict(out);
}

/** true, если объект похож на снимок Life OS (любой поддерживаемой версии). */
export function looksLikeLifeState(data: unknown): boolean {
  return isObj(data) && typeof data['schemaVersion'] === 'number' && SECTIONS.every((k) => k in data);
}

export function normalizeState(data: unknown, source: string): AppState {
  if (!isObj(data)) throw new SchemaError(`${source}: это не снимок Life OS`);
  const version = data['schemaVersion'];
  if (!isSafeInt(version) || version < 1) throw new SchemaError(`${source}: некорректная версия схемы`);
  if (version > SCHEMA_VERSION) {
    throw new SchemaError(
      `${source}: версия схемы ${version}, приложение понимает до ${SCHEMA_VERSION}. Обнови приложение.`,
    );
  }
  for (const key of SECTIONS) {
    if (!isObj(data[key])) throw new SchemaError(`${source}: нет раздела ${key}`);
  }

  const meta = validateMeta(data['meta'], source);
  const accounts = validateAccounts(data['accounts'] as Record<string, unknown>, source);
  const movements = validateMovements(data['movements'] as Record<string, unknown>, accounts, source);
  const items = validateItems(data['items'] as Record<string, unknown>, source);
  const containers = validateContainers(data['containers'] as Record<string, unknown>, source);
  const rules = validateRules(data['rules'] as Record<string, unknown>, accounts, source);
  const events = validateEvents(data['events'] as Record<string, unknown>, source);
  const docs = validateDocs(data['docs'], source);

  return {
    schemaVersion: SCHEMA_VERSION,
    meta,
    items,
    containers,
    rules,
    accounts,
    movements,
    events,
    docs,
  };
}
