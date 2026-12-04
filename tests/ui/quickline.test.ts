import { describe, expect, it } from 'vitest';
import { guessCategory, parseQuickLine } from '../../src/ui/dash/quickline';

describe('parseQuickLine', () => {
  it('пустая строка', () => {
    expect(parseQuickLine('   ')).toEqual({ kind: 'empty' });
  });

  it('расход: сумма и заметка', () => {
    expect(parseQuickLine('350 кофе')).toEqual({
      kind: 'expense',
      amountText: '350',
      category: 'food-out',
      note: 'кофе',
    });
  });

  it('расход: дробная сумма нормализуется к запятой, а сигареты не попадают в Здоровье', () => {
    expect(parseQuickLine('299.50 сигареты')).toEqual({
      kind: 'expense',
      amountText: '299,50',
      category: 'other',
      note: 'сигареты',
    });
    expect(parseQuickLine('450.50 аптека')).toEqual({
      kind: 'expense',
      amountText: '450,50',
      category: 'health',
      note: 'аптека',
    });
  });

  it('расход: суффикс «р» не съедает слово', () => {
    expect(parseQuickLine('350р такси')).toMatchObject({ kind: 'expense', amountText: '350', category: 'transport' });
    expect(parseQuickLine('350 рыба')).toMatchObject({ kind: 'expense', amountText: '350', note: 'рыба', category: 'other' });
  });

  it('смена с плюсом и словом', () => {
    expect(parseQuickLine('+5000 смена')).toEqual({ kind: 'shift', amountText: '5000' });
    expect(parseQuickLine('+5000')).toEqual({ kind: 'shift', amountText: '5000' });
    expect(parseQuickLine('смена 6800')).toEqual({ kind: 'shift', amountText: '6800' });
  });

  it('плюс с чужим словом не угадывается', () => {
    expect(parseQuickLine('+500 подарок').kind).toBe('invalid');
  });

  it('ссылка уходит в блокнот', () => {
    expect(parseQuickLine('https://example.com/a')).toEqual({ kind: 'link', text: 'https://example.com/a' });
  });

  it('умная строка: jp минуты, хотелка 72ч и префикс задачи', () => {
    expect(parseQuickLine('jp 45')).toEqual({ kind: 'jp', minutes: 45 });
    expect(parseQuickLine('японский +30м')).toEqual({ kind: 'jp', minutes: 30 });
    expect(parseQuickLine('хочу наушники Sony 4500')).toEqual({
      kind: 'wish',
      text: 'наушники Sony',
      priceText: '4500',
    });
    expect(parseQuickLine('задача сдать CRUD №2')).toEqual({
      kind: 'task',
      text: 'сдать CRUD №2',
    });
  });

  it('обычный текст и «1С» остаются задачей', () => {
    expect(parseQuickLine('оплатить Switch')).toEqual({ kind: 'task', text: 'оплатить Switch' });
    expect(parseQuickLine('1С разобраться')).toEqual({ kind: 'task', text: '1С разобраться' });
  });
});

describe('guessCategory', () => {
  it('без совпадений: прочее', () => {
    expect(guessCategory('что-то')).toBe('other');
    expect(guessCategory('Магнит')).toBe('groceries');
  });
});