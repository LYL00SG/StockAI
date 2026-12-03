import { describe, expect, it } from 'vitest';
import { addTradingDays, lastCompletedDate, tradingDays } from './calendar';

// Wed 2026-12-02 and Thu 2026-12-03 are weekdays; Sat 2026-12-05 is not.
const bars = ['2026-12-01', '2026-12-02', '2026-12-03'];

describe('lastCompletedDate', () => {
  it('US: drops today’s bar at 22:00 MYT (09:00 ET same day, market not open)', () => {
    // 2026-12-03 22:00 MYT = 2026-12-03 14:00 UTC = 09:00 ET
    expect(lastCompletedDate('US', bars, new Date('2026-12-03T14:00:00Z'))).toBe('2026-12-02');
  });

  it('US: drops today’s bar mid-session (11:00 ET)', () => {
    expect(lastCompletedDate('US', bars, new Date('2026-12-03T16:00:00Z'))).toBe('2026-12-02');
  });

  it('US: keeps today’s bar after the close buffer (17:00 ET)', () => {
    expect(lastCompletedDate('US', bars, new Date('2026-12-03T22:00:00Z'))).toBe('2026-12-03');
  });

  it('MY: keeps the last bar on a Saturday', () => {
    expect(lastCompletedDate('MY', bars, new Date('2026-12-05T04:00:00Z'))).toBe('2026-12-03');
  });

  it('MY: drops today’s bar before 17:30 MYT, keeps it after', () => {
    expect(lastCompletedDate('MY', bars, new Date('2026-12-03T06:00:00Z'))).toBe('2026-12-02'); // 14:00 MYT
    expect(lastCompletedDate('MY', bars, new Date('2026-12-03T10:00:00Z'))).toBe('2026-12-03'); // 18:00 MYT
  });

  it('returns null when there are no bars', () => {
    expect(lastCompletedDate('US', [], new Date())).toBeNull();
  });
});

describe('tradingDays / addTradingDays', () => {
  it('sorts and dedupes', () => {
    expect(tradingDays(['2026-12-03', '2026-12-01', '2026-12-03'])).toEqual(['2026-12-01', '2026-12-03']);
  });

  it('counts trading days after `from`', () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07'];
    expect(addTradingDays(days, '2026-12-01', 3)).toBe('2026-12-04');
    expect(addTradingDays(days, '2026-12-04', 1)).toBe('2026-12-07');
  });

  it('works when `from` is not a trading day', () => {
    const days = ['2026-12-04', '2026-12-07', '2026-12-08'];
    expect(addTradingDays(days, '2026-12-05', 1)).toBe('2026-12-07');
  });

  it('returns null past the known calendar', () => {
    const days = ['2026-12-01', '2026-12-02'];
    expect(addTradingDays(days, '2026-12-01', 3)).toBeNull();
    expect(addTradingDays(days, '2026-12-02', 1)).toBeNull();
  });
});
