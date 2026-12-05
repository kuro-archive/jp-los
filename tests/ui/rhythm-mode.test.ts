import { describe, expect, it } from 'vitest';
import { rhythmModeForDay } from '../../src/ui/dash/data';

describe('daily rhythm mode', () => {
  const today = '2026-12-04' as const;

  it('uses the automatic shift suggestion if no manual choice exists', () => {
    expect(rhythmModeForDay(today, {}, true)).toBe(true);
    expect(rhythmModeForDay(today, {}, false)).toBe(false);
  });

  it('respects a manually selected mode for that date', () => {
    expect(rhythmModeForDay(today, { [today]: false }, true)).toBe(false);
    expect(rhythmModeForDay(today, { [today]: true }, false)).toBe(true);
  });

  it('does not reuse a mode override from another day', () => {
    expect(rhythmModeForDay(today, { '2026-12-03': true }, false)).toBe(false);
  });
});
