import { describe, expect, it } from 'vitest';

import {
  addDaysToDayKey,
  dayKeyToPktDate,
  dayKeyToRangeLabel,
  facilityDayKey,
  facilityToday,
  formatDateTime,
  formatDayKey,
  formatTime,
  fromFacilityInput,
  shortDateTime,
  toFacilityInput,
} from '../src/shared/time.js';

describe('facility time helpers', () => {
  it('formats timestamps in facility time regardless of the process timezone', () => {
    expect(formatDateTime('2026-12-28T05:00:00.000Z')).toBe('28 Dec 2026, 10:00 AM');
    expect(formatTime('2026-12-28T15:05:00.000Z')).toBe('8:05 PM');
    expect(facilityDayKey('2026-12-28T20:00:00.000Z')).toBe('2026-12-29');
    expect(formatDateTime(null)).toBe('—');
    expect(formatTime('not-a-date')).toBe('—');
  });

  it('round-trips datetime-local values as facility time', () => {
    const iso = fromFacilityInput('2026-12-28T09:30');
    expect(iso).toBe('2026-12-28T09:30:00+05:00');
    expect(toFacilityInput(iso)).toBe('2026-12-28T09:30');
    expect(fromFacilityInput('')).toBeNull();
    expect(fromFacilityInput('garbage')).toBeNull();
    expect(toFacilityInput(null)).toBe('');
  });

  it('computes day keys, ranges and today boundaries in facility time', () => {
    expect(addDaysToDayKey('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDaysToDayKey('2026-12-28', -1)).toBe('2026-12-27');
    expect(dayKeyToRangeLabel('2026-12-28', '2026-12-28')).toBe('28 Dec 2026');
    expect(dayKeyToRangeLabel('2026-12-28', '2026-12-30')).toBe('28 – 30 Dec 2026');
    expect(dayKeyToRangeLabel('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 2 Jan 2027');
    expect(formatDayKey('2026-12-28', { weekday: true })).toBe('Mon 28 Dec 2026');
    expect(
      facilityToday(new Date('2026-12-28T20:00:00.000Z')),
    ).toEqual({ dayKey: '2026-12-29', startIso: '2026-12-29T00:00:00+05:00' });
    expect(dayKeyToPktDate('2026-12-29').toISOString()).toBe('2026-12-28T19:00:00.000Z');
    expect(shortDateTime('2026-12-28T05:00:00.000Z')).toBe('28 Dec, 10:00 AM');
  });
});
