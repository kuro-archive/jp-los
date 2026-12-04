import { CATEGORY_TITLES, type Currency, type DayKey, type ExpenseCategoryId, type IncomeCategoryId } from './types';
import { formatMoney, parseMinor } from './money';
import { addDays, dayParts, formatDayRelative, makeDay } from './time';

export const QUARANTINE_HOURS = 72;

export interface CaptureDefaults {
  /** Последняя введённая сумма смены, минорные единицы. */
  lastShiftAmt: number | null;
  /** Последняя длительность смены, часы. */
  lastShiftHours: number | null;
}

export interface CaptureContext {
  today: DayKey;
  defaultCur: Currency;
  defaults: CaptureDefaults;
}

interface CaptureCommon {
  raw: string;
  title: string;
  day: DayKey;
  tags: string[];
  important: boolean;
  est: number | null;
  url: string | null;
  warnings: string[];
}

export type Capture = CaptureCommon &
  (
    | { kind: 'expense'; amt: number; cur: Currency; category: ExpenseCategoryId }
    | { kind: 'income'; amt: number; cur: Currency; category: IncomeCategoryId; hours: number | null }
    | { kind: 'wish'; amt: number; cur: Currency; quarantineHours: number }
    | { kind: 'task' }
    | { kind: 'card' }
    | { kind: 'inbox' }
  );

/* Грамматика:
 *   сумма        350 | 1,5 | ¥3000 | 3000₽ | +6800 (доход)
 *   дата         сегодня | вчера | завтра | ДД.ММ | ДД.ММ.ГГГГ
 *   тег          #net  (контейнер)
 *   оценка       ~40   (минуты)
 *   часы смены   12ч
 *   важно        !
 *   ключевые слова: хочу (хотелка 72ч), купил (расход), задача, вопрос (карточка), смена (доход)
 *   http(s)://…  → Входящие с URL
 * Дробная часть суммы — через запятую, точка зарезервирована под даты.
 */

const AMOUNT_RE = /^(\+)?([¥$€₽])?(\d+(?:,\d{1,2})?)(₽|¥|\$|€|руб|р)?$/i;
const DATE_RE = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/;
const EST_RE = /^~(\d{1,3})$/;
const HOURS_RE = /^(\d{1,2})ч$/;
const URL_RE = /^https?:\/\//i;

const CUR_BY_SYMBOL = new Map<string, Currency>([
  ['₽', 'RUB'],
  ['р', 'RUB'],
  ['руб', 'RUB'],
  ['¥', 'JPY'],
  ['$', 'USD'],
  ['€', 'EUR'],
]);

const DAY_WORDS = new Map<string, number>([
  ['сегодня', 0],
  ['вчера', -1],
  ['завтра', 1],
]);

const BOUGHT_VERBS = new Set(['купил', 'купила', 'купили', 'оплатил', 'оплатила']);

const CATEGORY_ALIASES = new Map<string, ExpenseCategoryId>([
  ['кофе', 'food-out'],
  ['обед', 'food-out'],
  ['ужин', 'food-out'],
  ['завтрак', 'food-out'],
  ['кафе', 'food-out'],
  ['ресторан', 'food-out'],
  ['доставка', 'food-out'],
  ['еда', 'food-out'],
  ['продукты', 'groceries'],
  ['магазин', 'groceries'],
  ['пятерочка', 'groceries'],
  ['вкусвилл', 'groceries'],
  ['ашан', 'groceries'],
  ['такси', 'transport'],
  ['метро', 'transport'],
  ['бензин', 'transport'],
  ['проезд', 'transport'],
  ['транспорт', 'transport'],
]);

interface Amount {
  minor: number;
  cur: Currency;
  plus: boolean;
}

const norm = (s: string): string => s.toLowerCase().replace(/ё/g, 'е');

function capitalize(s: string): string {
  return s === '' ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

function readAmount(m: RegExpExecArray, defaultCur: Currency): Amount | null {
  const symbol = (m[2] ?? m[4] ?? '').toLowerCase();
  const cur = symbol === '' ? defaultCur : (CUR_BY_SYMBOL.get(symbol) ?? defaultCur);
  const minor = parseMinor(m[3] ?? '', cur);
  if (minor === null || minor <= 0) return null;
  return { minor, cur, plus: m[1] === '+' };
}

function detectCategory(words: readonly string[]): ExpenseCategoryId {
  for (const w of words) {
    const category = CATEGORY_ALIASES.get(norm(w));
    if (category !== undefined) return category;
  }
  return 'other';
}

/** Возвращает null для пустого ввода. Всё нераспознанное уходит в inbox, ничего не теряется. */
export function parseCapture(input: string, ctx: CaptureContext): Capture | null {
  const raw = input.trim();
  if (raw === '') return null;

  const warnings: string[] = [];
  const tags: string[] = [];
  const words: string[] = [];
  let important = false;
  let est: number | null = null;
  let day: DayKey = ctx.today;
  let amount: Amount | null = null;
  let hours: number | null = null;
  let url: string | null = null;
  let wish = false;
  let task = false;
  let card = false;
  let shift = false;

  for (const rawTok of raw.split(/\s+/)) {
    let tok = rawTok;

    if (URL_RE.test(tok)) {
      url ??= tok;
      continue;
    }
    if (tok.startsWith('!')) {
      important = true;
      tok = tok.slice(1);
      if (tok === '') continue;
    }
    if (tok.startsWith('#')) {
      const tag = norm(tok.slice(1));
      if (tag !== '') tags.push(tag);
      continue;
    }
    const estMatch = EST_RE.exec(tok);
    if (estMatch) {
      const n = Number(estMatch[1]);
      if (n > 0) est = n;
      continue;
    }
    const hoursMatch = HOURS_RE.exec(tok);
    if (hoursMatch) {
      hours = Number(hoursMatch[1]);
      continue;
    }
    const dateMatch = DATE_RE.exec(tok);
    if (dateMatch) {
      const dd = Number(dateMatch[1]);
      const mm = Number(dateMatch[2]);
      const yy = dateMatch[3] !== undefined ? Number(dateMatch[3]) : dayParts(ctx.today).y;
      const parsed = makeDay(yy, mm, dd);
      if (parsed !== null) day = parsed;
      else warnings.push(`дата «${tok}» не распознана`);
      continue;
    }
    const n = norm(tok);
    const dayShift = DAY_WORDS.get(n);
    if (dayShift !== undefined) {
      day = addDays(ctx.today, dayShift);
      continue;
    }
    const amountMatch = AMOUNT_RE.exec(tok);
    if (amountMatch) {
      const parsedAmount = readAmount(amountMatch, ctx.defaultCur);
      if (parsedAmount === null) {
        words.push(tok);
      } else if (amount !== null) {
        warnings.push('несколько сумм: взята первая');
      } else {
        amount = parsedAmount;
      }
      continue;
    }
    if (n === 'хочу') { wish = true; continue; }
    if (BOUGHT_VERBS.has(n)) continue;
    if (n === 'задача') { task = true; continue; }
    if (n === 'вопрос') { card = true; continue; }
    if (n === 'смена') { shift = true; continue; }
    words.push(tok);
  }

  const titleText = capitalize(words.join(' '));
  const common = { raw, day, tags, important, est, url, warnings };

  const inbox = (): Capture => ({ ...common, title: titleText || raw, kind: 'inbox' });

  if (url !== null) return inbox();

  if (wish) {
    if (amount === null) {
      warnings.push('для хотелки нужна сумма');
      return inbox();
    }
    return {
      ...common,
      title: titleText || 'Хотелка',
      kind: 'wish',
      amt: amount.minor,
      cur: amount.cur,
      quarantineHours: QUARANTINE_HOURS,
    };
  }

  if (shift) {
    const amt = amount?.minor ?? ctx.defaults.lastShiftAmt;
    if (amt === null) {
      warnings.push('для смены укажите сумму');
      return inbox();
    }
    return {
      ...common,
      title: titleText || 'Смена',
      kind: 'income',
      amt,
      cur: amount?.cur ?? ctx.defaultCur,
      category: 'shift',
      hours: hours ?? ctx.defaults.lastShiftHours,
    };
  }

  if (amount?.plus) {
    return {
      ...common,
      title: titleText || 'Доход',
      kind: 'income',
      amt: amount.minor,
      cur: amount.cur,
      category: 'other-income',
      hours: null,
    };
  }

  if (task) return { ...common, title: titleText || 'Задача', kind: 'task' };
  if (card) return { ...common, title: titleText || 'Карточка', kind: 'card' };

  if (amount !== null) {
    return {
      ...common,
      title: titleText || 'Расход',
      kind: 'expense',
      amt: amount.minor,
      cur: amount.cur,
      category: detectCategory(words),
    };
  }

  return inbox();
}

/** Строка предпросмотра под полем ввода: «Расход · 350 ₽ · Еда вне дома · сегодня». */
export function describeCapture(c: Capture, today: DayKey): string {
  const when = formatDayRelative(c.day, today);
  switch (c.kind) {
    case 'expense':
      return ['Расход', formatMoney(c.amt, c.cur), CATEGORY_TITLES[c.category], when].join(' · ');
    case 'income': {
      const label = c.category === 'shift' ? 'Смена' : 'Доход';
      const parts = [label, formatMoney(c.amt, c.cur, { sign: true })];
      if (c.hours !== null) parts.push(`${c.hours} ч`);
      parts.push(when);
      return parts.join(' · ');
    }
    case 'wish':
      return ['Хотелка', formatMoney(c.amt, c.cur), `решить через ${c.quarantineHours} ч`].join(' · ');
    case 'task': {
      const parts = ['Задача', when];
      if (c.est !== null) parts.push(`~${c.est} мин`);
      if (c.important) parts.push('важно');
      return parts.join(' · ');
    }
    case 'card':
      return ['Карточка', c.title, ...c.tags.map((t) => `#${t}`)].join(' · ');
    case 'inbox':
      return ['Входящие', c.title].join(' · ');
  }
}