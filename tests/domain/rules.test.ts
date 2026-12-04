import { describe, expect, it } from 'vitest';
import { occurrenceKey } from '../../src/domain/rules';

describe('occurrenceKey', () => {
  it('формат ruleId@dueDay', () => {
    expect(occurrenceKey('rul_01', '2026-12-01')).toBe('rul_01@2026-12-01');
  });
});