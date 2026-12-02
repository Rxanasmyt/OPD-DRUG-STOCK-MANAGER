// The suite runs in America/Los_Angeles (src/test-global-setup.ts) so machine-local-time dependencies fail here. This pins that setup AND that the app's
// date helpers still answer in Bangkok time regardless of the machine zone.
import { describe, it, expect } from 'vitest';
import { isoDate } from './utils/format';

describe('timezone independence', () => {
  it('the test process is NOT running in Bangkok or UTC (otherwise this suite proves nothing about machine-local time)', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).not.toBe(-420); // Bangkok
    expect(new Date(2026, 0, 1).getTimezoneOffset()).not.toBe(0);    // UTC
  });
  it('isoDate answers in Bangkok time whatever the machine zone is', () => {
    expect(isoDate(Date.parse('2026-01-08T16:59:59Z'))).toBe('2026-01-08'); // 23:59:59 in Bangkok
    expect(isoDate(Date.parse('2026-01-08T17:00:00Z'))).toBe('2026-01-09'); // 00:00:00 next day in Bangkok
  });
});
