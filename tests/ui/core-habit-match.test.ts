import { describe, expect, it } from 'vitest';
import { matchCoreHabit } from '../../src/ui/dash/data';

describe('matchCoreHabit', () => {
  it('prioritizes canonical ids and recognizes renamed/recreated core habits by label', () => {
    expect(matchCoreHabit({ id: 'jp', label: 'другое' })).toBe('jp');
    expect(matchCoreHabit({ id: 'new-jp-id', label: 'ЯПОНСКИЙ — N4' })).toBe('jp');
    expect(matchCoreHabit({ id: 'new-jp-id', label: 'にほんご' })).toBe('jp');
    expect(matchCoreHabit({ id: 'new-net-id', label: 'Карточки .NET' })).toBe('net');
    expect(matchCoreHabit({ id: 'new-code-id', label: 'Код руками' })).toBe('code');
    expect(matchCoreHabit({ id: 'custom', label: 'Прогулка' })).toBeNull();
  });
});
