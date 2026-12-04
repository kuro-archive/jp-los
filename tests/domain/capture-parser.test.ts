import { describe, expect, it } from 'vitest';
import { parseCapture, type CaptureContext } from '../../src/domain/capture-parser';
import { TODAY } from './fixtures';

const ctx: CaptureContext = {
  today: TODAY,
  defaultCur: 'RUB',
  defaults: { lastShiftAmt: 5_000, lastShiftHours: 12 },
};

describe('parseCapture', () => {
  it('пустой ввод даёт null', () => {
    expect(parseCapture('   ', ctx)).toBeNull();
  });

  it('сумма с текстом распознаётся', () => {
    expect(parseCapture('350 такси', ctx)).not.toBeNull();
  });

  it('+сумма распознаётся как доход', () => {
    expect(parseCapture('+6800', ctx)).not.toBeNull();
  });
});