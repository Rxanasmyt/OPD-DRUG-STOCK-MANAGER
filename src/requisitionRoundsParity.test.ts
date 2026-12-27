// scripts/notify-low-stock.mjs keeps its own copy of the requisition round dates and the emergency horizon (it runs outside the Vite build) — keep them identical to utils/requisitionRounds.ts / assessEmergency().
import { it, expect } from 'vitest';
import { requisitionDueDates } from './utils/requisitionRounds';
import { assessEmergency, EMERGENCY_SAFETY } from './store/selectors';
// @ts-expect-error untyped script
import { requisitionDueIsos, daysToNextRegularDelivery, EMERGENCY_SAFETY as SCRIPT_SAFETY } from '../scripts/notify-low-stock.mjs';
it('round dates (2026–2030) and the emergency horizon (every 5 h over 2 years) match the app', () => {
  const bad: string[] = [];
  for (let y = 2026; y <= 2030; y++) for (let m = 1; m <= 12; m++) {
    const a = requisitionDueDates(y, m).map((d) => d.iso), b = requisitionDueIsos(y, m);
    if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(y + '-' + m + ' ' + a + ' / ' + b);
  }
  const m = { id: 'x', name: 'x', active: true, used30: 30, usedPrev30: 0, parSub: 100, parFloor: 10, floor: 0, volatility: 1 } as any;
  for (let t = Date.parse('2026-01-01T01:00:00Z'); t < Date.parse('2027-12-31T00:00:00Z'); t += 5 * 3600000) {
    const a = assessEmergency(m, 0, { now: t, leadDays: 7 }).horizonDays, b = daysToNextRegularDelivery(t, 7);
    if (a !== b) { bad.push(new Date(t).toISOString() + ' app ' + a + ' script ' + b); if (bad.length > 5) break; }
  }
  expect(bad).toEqual([]);
  expect(SCRIPT_SAFETY).toBe(EMERGENCY_SAFETY);
});

// @ts-expect-error untyped script
import { daysToFollowingDelivery } from '../scripts/notify-low-stock.mjs';
import { requisitionRoundFor } from './utils/requisitionRounds';
it('LINE emergency quantity uses the same "regular delivery after the next one" as the app', () => {
  const bad: string[] = [];
  for (let t = Date.parse('2026-01-01T01:00:00Z'); t < Date.parse('2027-12-31T00:00:00Z'); t += 7 * 3600000) {
    const iso = new Date(t + 7 * 3600000).toISOString().slice(0, 10);
    const r = requisitionRoundFor(iso); const orderIso = r.isDueToday ? iso : r.next.iso;
    const follow = Date.parse(requisitionRoundFor(orderIso).next.iso + 'T00:00:00+07:00') + 7 * 86400000;
    const app = Math.max(1, Math.ceil((follow - t) / 86400000));
    if (app !== daysToFollowingDelivery(t, 7)) { bad.push(iso + ' app ' + app + ' script ' + daysToFollowingDelivery(t, 7)); if (bad.length > 4) break; }
  }
  expect(bad).toEqual([]);
});

// @ts-expect-error untyped script
import { isWorkingDay as scriptIsWorkingDay } from '../scripts/moph-notify.mjs';
import { isWorkingDay } from './utils/thaiHolidays';
it('the LINE scripts know the same working days (every day 2026–2030)', () => {
  const bad: string[] = [];
  for (let t = Date.parse('2026-01-01T12:00:00Z'); t < Date.parse('2031-01-01T00:00:00Z'); t += 86400000) { const iso = new Date(t).toISOString().slice(0, 10); if (isWorkingDay(iso) !== scriptIsWorkingDay(iso)) bad.push(iso); }
  expect(bad).toEqual([]);
});
