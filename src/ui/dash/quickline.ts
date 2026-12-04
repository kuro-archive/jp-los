import type { CaptureCategory } from './model';

export type QuickParse =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'shift'; readonly amountText: string }
  | {
      readonly kind: 'expense';
      readonly amountText: string;
      readonly category: CaptureCategory;
      readonly note: string;
    }
  | { readonly kind: 'jp'; readonly minutes: number }
  | { readonly kind: 'wish'; readonly text: string; readonly priceText: string }
  | { readonly kind: 'link'; readonly text: string }
  | { readonly kind: 'task'; readonly text: string };

const NUM = '(\\d+(?:[.,]\\d{1,2})?)';
const CUR = '(?:\\s*(?:₽|(?:руб|р)\\.?(?=\\s|$)))?';

const URL_RE = /https?:\/\/\S+/i;
const INCOME_RE = new RegExp(`^\\+\\s*${NUM}${CUR}(?:\\s+(.+))?$`, 'i');
const SHIFT_WORD_RE = new RegExp(`^смен[а-яё]*\\s+${NUM}${CUR}$`, 'i');
const EXPENSE_RE = new RegExp(`^[-−–]?\\s*${NUM}${CUR}(?:\\s+(.+))?$`, 'i');

const HINTS: ReadonlyArray<readonly [CaptureCategory, RegExp]> = [
  ['groceries', /продукт|магнит|пят[её]р|перекр|вкусвилл|хлеб|молок|ашан|лента/i],
  ['food-out', /кофе|кафе|обед|ужин|завтрак|перекус|столов|шаурм|пицц|бургер|ресторан/i],
  ['transport', /такси|метро|автобус|проезд|бензин|электричк|самокат/i],
  ['other', /сигарет|табак|вейп|стикс|стики/i],
  ['health', /аптек|лекарств|врач|здоров|стомат|анализ|витамин/i],
];

const normalize = (amount: string): string => amount.replace('.', ',');

export function guessCategory(note: string): CaptureCategory {
  for (const [category, pattern] of HINTS) {
    if (pattern.test(note)) return category;
  }
  return 'other';
}

/**
 * «350 кофе» → расход, «+5000 смена» / «смена 6800» → смена,
 * ссылка → блокнот, всё остальное → задача.
 * Дело, которое начинается с числа, нужно начинать словом.
 */
export function parseQuickLine(input: string): QuickParse {
  const text = input.trim();
  if (text === '') return { kind: 'empty' };
  if (URL_RE.test(text)) return { kind: 'link', text };

  const jpMatch = /^(?:jp|японский|япон|anki|анки)\s*\+?(\d{1,3})\s*(?:м|мин|m)?$/i.exec(text);
  if (jpMatch !== null && jpMatch[1] !== undefined) {
    const minutes = Number(jpMatch[1]);
    if (minutes > 0) return { kind: 'jp', minutes };
  }

  const wishMatch = /^(?:хочу|хотелка|карантин)\s+(.+)$/i.exec(text);
  if (wishMatch !== null && wishMatch[1] !== undefined) {
    const body = wishMatch[1].trim();
    const tailNum = new RegExp(`^(.*?)\\s+${NUM}${CUR}$`, 'i').exec(body);
    if (
      tailNum !== null &&
      tailNum[1] !== undefined &&
      tailNum[2] !== undefined &&
      tailNum[1].trim() !== ''
    ) {
      return {
        kind: 'wish',
        text: tailNum[1].trim(),
        priceText: normalize(tailNum[2]),
      };
    }
    return { kind: 'wish', text: body, priceText: '' };
  }

  const taskPref = /^(?:задача|дело|todo)\s+(.+)$/i.exec(text);
  if (taskPref !== null && taskPref[1] !== undefined && taskPref[1].trim() !== '') {
    return { kind: 'task', text: taskPref[1].trim() };
  }

  const income = INCOME_RE.exec(text);
  if (income !== null) {
    const amount = income[1];
    const rest = (income[2] ?? '').trim();
    if (amount !== undefined) {
      if (rest === '' || /^смен/i.test(rest)) {
        return { kind: 'shift', amountText: normalize(amount) };
      }
      return { kind: 'invalid', message: 'Доход пока записывается только как смена: +5000 смена.' };
    }
  }

  const shiftWord = SHIFT_WORD_RE.exec(text);
  if (shiftWord !== null && shiftWord[1] !== undefined) {
    return { kind: 'shift', amountText: normalize(shiftWord[1]) };
  }

  const expense = EXPENSE_RE.exec(text);
  if (expense !== null && expense[1] !== undefined) {
    const note = (expense[2] ?? '').trim();
    return {
      kind: 'expense',
      amountText: normalize(expense[1]),
      category: guessCategory(note),
      note,
    };
  }

  return { kind: 'task', text };
}