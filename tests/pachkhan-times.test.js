import { describe, it, expect } from 'vitest';
import { computeNavkarsiTime, formatPachkhanBlock, formatPachkhanAnswer } from '../src/pachkhan-times.js';

// Sunrise fixed at 06:00:00 UTC in a UTC-timezone city, so the offset is easy
// to verify by hand: 48min -> 06:48.
const sunInfo = {
  city: 'Testville',
  sunriseISO: '2026-07-04T06:00:00+00:00',
  timezoneId: 'UTC',
};

describe('computeNavkarsiTime', () => {
  it('is 48 minutes after sunrise', () => {
    expect(computeNavkarsiTime(sunInfo)).toBe('06:48 AM');
  });
});

describe('formatPachkhanBlock', () => {
  it('is a Navkarsi-only line, visually separate from the reply above', () => {
    const block = formatPachkhanBlock(computeNavkarsiTime(sunInfo));
    expect(block).toBe('\n\n*Navkarsi ends:* 06:48 AM');
  });
});

describe('formatPachkhanAnswer', () => {
  it('includes the time, city, and day label', () => {
    const reply = formatPachkhanAnswer(computeNavkarsiTime(sunInfo), 'Testville', ' today');
    expect(reply).toContain('06:48 AM');
    expect(reply).toContain('Testville');
    expect(reply).toContain('today');
    expect(reply).toMatch(/ends at/);
  });
});
