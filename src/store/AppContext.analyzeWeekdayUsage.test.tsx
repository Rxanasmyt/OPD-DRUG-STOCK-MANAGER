// Regression test for a real request: "นำข้อมูลการจ่ายยาหน้างานจริงในแต่ละวันจันทร์-ศุกร์ นำมา
// วิเคราะห์การใช้ยาจริง เนื่องจากการใช้ยาแต่ละวันในคลินิกที่แตกต่างกัน ยาที่ใช้ในแต่ละวันก็จะ
// ต่างกัน...การคำนวณ min max และ par ต้องมีความแม่นยำมากๆ" — analyzeWeekdayUsage() mines real
// reconcile_hosxp tx history (the only source with a real per-dispense date) for a per-med
// weekday pattern, feeding suggestPar()'s floor-par sizing via Med.weekdayPeakFactor. See its
// own doc comment in AppContext.tsx and Med.weekdayPeakFactor's in types.ts.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { updateDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener, seedCollection, getLastBatchWrites } from '../test-utils/firebaseTestDouble';
import { asMedId, type MedId } from '../types';
import { isoDate } from '../utils/format';
import { coefficientOfVariation } from './selectors';

const DAY = 24 * 60 * 60 * 1000;
function bangkokNoon(y: number, m: number, d: number): number {
  return Date.UTC(y, m, d, 12, 0) - 7 * 60 * 60 * 1000;
}
// 2026-01-05 is a real Monday — Fri 2026-01-09 anchors "today" for this test (set via
// vi.setSystemTime isn't needed here since analyzeWeekdayUsage reads Date.now() internally and
// we instead seed tx timestamps RELATIVE to the real current time, each tagged with its own real
// weekday via bangkokWeekday — simplest to keep deterministic by building weeks backward from a
// fixed recent Monday instead of "now" itself, since the lookback window (91 days) comfortably
// covers either a real "now" or this fixed anchor as long as the anchor is recent).
const MONDAY = (w: number) => bangkokNoon(2026, 0, 5 - w * 7); // 2026-01-05, and each Monday before it
const TUESDAY = (w: number) => bangkokNoon(2026, 0, 6 - w * 7);
const WEDNESDAY = (w: number) => bangkokNoon(2026, 0, 7 - w * 7);
const THURSDAY = (w: number) => bangkokNoon(2026, 0, 8 - w * 7);
const FRIDAY = (w: number) => bangkokNoon(2026, 0, 9 - w * 7);

const SPIKE_MED = {
  id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 300, usedPrev30: 300,
};
const FLAT_MED = {
  id: 'm2', code: 'MED-0002', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A2',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 300, usedPrev30: 300,
};
const STALE_MED = {
  id: 'm3', code: 'MED-0003', name: 'Metformin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A3',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 300, usedPrev30: 300,
  weekdayPeakFactor: 2, weekdayPeakDay: 2, // a stale pattern from a previous run
};
const SPARSE_MED = {
  id: 'm4', code: 'MED-0004', name: 'Enalapril 5mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A4',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 20, usedPrev30: 20,
};
// Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่าค่า min
// max ปัจจุบันอย่างมาก" (เช่น phenytoin สั่ง 3 เดือน 270 เม็ดใน 1 เคส) — a drug with almost no
// ordinary daily usage, but ONE huge one-off dispense ~120 days ago: outside the 91-day
// weekday-pattern window entirely (so no weekdayPeakFactor gets set — there's no regular
// pattern, just a single real spike), but still inside the longer 180-day peak-day window.
const BURST_MED = {
  id: 'm5', code: 'MED-0005', name: 'Phenytoin 100mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 50, parFloor: 20, floor: 10, bin: 'A5',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 10, usedPrev30: 10,
};
// MONDAY(14) = 14 weeks (98 days) before the 2026-01-05 anchor — ~102 days before "now"
// (2026-01-09): past the 91-day weekday window, comfortably inside the 180-day peak window.
// A real Monday (not a weekend) so it isn't skipped by the "never reconciles on a weekend" gate.
const burstRows = [
  { type: 'reconcile_hosxp', name: BURST_MED.name, medId: BURST_MED.id, qty: -270, unit: 'เม็ด', by: 'u1', ts: MONDAY(14) },
];

// 8 weeks of history for SPIKE_MED: a clear, real Tuesday spike (50 vs 10 every other weekday) —
// avg = (10+50+10+10+10)/5 = 18, peak/avg ≈ 2.78 (well past the 1.15 "meaningful" threshold).
const spikeRows = Array.from({ length: 8 }, (_, w) => [
  { type: 'reconcile_hosxp', name: SPIKE_MED.name, medId: SPIKE_MED.id, qty: -10, unit: 'เม็ด', by: 'u1', ts: MONDAY(w) },
  { type: 'reconcile_hosxp', name: SPIKE_MED.name, medId: SPIKE_MED.id, qty: -50, unit: 'เม็ด', by: 'u1', ts: TUESDAY(w) },
  { type: 'reconcile_hosxp', name: SPIKE_MED.name, medId: SPIKE_MED.id, qty: -10, unit: 'เม็ด', by: 'u1', ts: WEDNESDAY(w) },
  { type: 'reconcile_hosxp', name: SPIKE_MED.name, medId: SPIKE_MED.id, qty: -10, unit: 'เม็ด', by: 'u1', ts: THURSDAY(w) },
  { type: 'reconcile_hosxp', name: SPIKE_MED.name, medId: SPIKE_MED.id, qty: -10, unit: 'เม็ด', by: 'u1', ts: FRIDAY(w) },
]).flat();

// 8 weeks of genuinely flat usage for both FLAT_MED and STALE_MED — same 20 units every weekday.
function flatRows(med: { id: string; name: string }) {
  return Array.from({ length: 8 }, (_, w) => [
    { type: 'reconcile_hosxp', name: med.name, medId: med.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: MONDAY(w) },
    { type: 'reconcile_hosxp', name: med.name, medId: med.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: TUESDAY(w) },
    { type: 'reconcile_hosxp', name: med.name, medId: med.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: WEDNESDAY(w) },
    { type: 'reconcile_hosxp', name: med.name, medId: med.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: THURSDAY(w) },
    { type: 'reconcile_hosxp', name: med.name, medId: med.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: FRIDAY(w) },
  ]).flat();
}

// Only 2 weeks of history (below MIN_OCC_PER_WEEKDAY=4) — a real Tuesday-looking spike, but not
// enough data to trust yet.
const sparseRows = Array.from({ length: 2 }, (_, w) => [
  { type: 'reconcile_hosxp', name: SPARSE_MED.name, medId: SPARSE_MED.id, qty: -2, unit: 'เม็ด', by: 'u1', ts: MONDAY(w) },
  { type: 'reconcile_hosxp', name: SPARSE_MED.name, medId: SPARSE_MED.id, qty: -20, unit: 'เม็ด', by: 'u1', ts: TUESDAY(w) },
]).flat();

function Harness() {
  const { analyzeWeekdayUsage } = useApp();
  return <button onClick={analyzeWeekdayUsage}>analyze-weekday</button>;
}

afterEach(() => vi.useRealTimers());

describe('analyzeWeekdayUsage — real weekday-pattern regression', () => {
  it('sets weekdayPeakFactor/weekdayPeakDay only for a med with a real, confident weekday spike; skips flat and sparse meds; clears a stale factor that has since flattened', async () => {
    // "Now" pinned to the most recent Friday in the fixture (2026-01-09) — all MONDAY(w)..
    // FRIDAY(w) timestamps above are built relative to this same fixed anchor, so they land
    // inside analyzeWeekdayUsage's 91-day lookback window regardless of the real wall-clock date.
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [SPIKE_MED, FLAT_MED, STALE_MED, SPARSE_MED, BURST_MED]);
    seedCollection('txs', [...spikeRows, ...flatRows(FLAT_MED), ...flatRows(STALE_MED), ...sparseRows, ...burstRows]);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    await waitFor(() => expect(getLastBatchWrites().length).toBeGreaterThan(0));

    const writes = getLastBatchWrites();
    const byPath = Object.fromEntries(writes.map((w) => [w.path, w.data]));

    // SPIKE_MED: a real, confident Tuesday spike — factor set, day = 2 (Tuesday).
    expect(byPath['meds/m1']).toBeDefined();
    expect(byPath['meds/m1']!.weekdayPeakDay).toBe(2);
    expect(byPath['meds/m1']!.weekdayPeakFactor as number).toBeGreaterThan(1.15);
    // Follow-up request ("มีอะไรตกหล่นบ้าง...ทำทั้งหมด"): confidence (occurrence count) and the
    // full per-weekday shape are recorded alongside the bare peak factor/day.
    expect(byPath['meds/m1']!.weekdayPeakOccurrences).toBe(8); // all 8 weeks of fixture data
    expect(byPath['meds/m1']!.weekdayPattern as number[]).toHaveLength(5);
    // pattern[1] is Tuesday (index = wd-1) — the peak day itself must read as the biggest ratio.
    const spikePattern = byPath['meds/m1']!.weekdayPattern as number[];
    expect(spikePattern[1]).toBe(Math.max(...spikePattern));

    // FLAT_MED: genuinely flat usage — no weekday-pattern write (never had a factor, data is
    // flat), but a real peak-day value still gets recorded (its own worst-day scan doesn't
    // require regular weekday confidence — see the dedicated peak-day describe block below for
    // what that signal is actually FOR; a flat med's "peak" is simply its ordinary daily amount).
    expect(byPath['meds/m2']).toBeDefined();
    expect(byPath['meds/m2']!.weekdayPeakFactor).toBeUndefined();
    expect(byPath['meds/m2']!.peakDayQty).toBe(20);

    // STALE_MED: had a stale factor from a previous run, but this round's data is flat —
    // explicitly cleared (deleteField() resolves to undefined in the test double).
    expect(byPath['meds/m3']).toBeDefined();
    expect(byPath['meds/m3']!.weekdayPeakFactor).toBeUndefined();
    expect(byPath['meds/m3']!.weekdayPeakDay).toBeUndefined();
    expect(byPath['meds/m3']!.weekdayPeakOccurrences).toBeUndefined();
    expect(byPath['meds/m3']!.weekdayPattern).toBeUndefined();

    // SPARSE_MED: a real-looking spike shape, but only 2 weeks of data — not enough to trust a
    // WEEKDAY pattern from, so no weekdayPeakFactor write; its peak-day scan has no such
    // confidence bar though, so the real 20-unit day it did see still gets recorded.
    expect(byPath['meds/m4']).toBeDefined();
    expect(byPath['meds/m4']!.weekdayPeakFactor).toBeUndefined();
    expect(byPath['meds/m4']!.peakDayQty).toBe(20);

    // BURST_MED (the real-world "phenytoin" case): a single huge one-off dispense ~102 days
    // ago — outside the 91-day weekday window entirely (no regular pattern to detect, so no
    // weekdayPeakFactor), but inside the 180-day peak window. This is the actual fix: Max/sub
    // par now gets clamped to at least this real worst-case day (see suggestPar() in
    // selectors.ts), not just the smoothed 30-day average that would otherwise hide it.
    expect(byPath['meds/m5']).toBeDefined();
    expect(byPath['meds/m5']!.weekdayPeakFactor).toBeUndefined();
    expect(byPath['meds/m5']!.peakDayQty).toBe(270);
  });
});

// Real-world request: "ยาบางตัว min max par ไม่เหมาะสม...จำนวนยาในการใช้ 1 ครั้ง เยอะกว่าค่า min
// max ปัจจุบันอย่างมาก" — dedicated coverage for the peak-day signal itself, independent of the
// combined-fixture test above: a med whose single worst real day already exceeds its current
// Max is exactly the "เบิกฉุกเฉิน" risk this exists to catch.
describe('analyzeWeekdayUsage — peak single-day usage regression', () => {
  it('records the real worst single calendar day for a med with an infrequent large one-off dispense, with the date that backs it', async () => {
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [BURST_MED]);
    seedCollection('txs', burstRows);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    await waitFor(() => expect(getLastBatchWrites().length).toBeGreaterThan(0));

    const [write] = getLastBatchWrites();
    expect(write.path).toBe('meds/m5');
    expect(write.data!.peakDayQty).toBe(270);
    expect(write.data!.peakDayDate).toBe('2025-09-29'); // MONDAY(14) — see burstRows' own comment
  });

  it('does not re-write an unchanged peak on a later run', async () => {
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<><Harness /><Toast /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // Already carries the exact same peak this run would find — nothing new to write. Single
    // real day in the fixture, so its own 90th-percentile is that same 270 figure too.
    fireCollection('meds', [{ ...BURST_MED, peakDayQty: 270, peakDayDate: '2025-09-29', peakDayP90Qty: 270 }]);
    seedCollection('txs', burstRows);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    // BURST_MED's single real day sits outside the 91-day weekday window entirely, so it's
    // never even counted as "analyzed" for that purpose — this lone-med run falls through to
    // the "no history at all within the weekday window" message, not the "found nothing NEW"
    // one. Either way, the real assertion is the same: nothing gets written.
    await screen.findByText(/ยังไม่มียาตัวไหนมีประวัติ HOSxP ต่อเนื่องพอจะวิเคราะห์/);
    expect(getLastBatchWrites().length).toBe(0);
  });

  // Real-world report (follow-up): METFORMIN - PL 500 mg. — one 11,514-unit day against ~24
  // other real days all under 700 drove suggestPar()'s Max/Min clamp to that single outlier,
  // swamping the admin's intended shelf coverage. This replicates that exact shape (same
  // proportions) and proves peakDayP90Qty lands nowhere near the outlier while peakDayQty (kept
  // for admin-facing awareness — see Med.peakDayQty's own doc comment) still records it exactly.
  it('computes peakDayP90Qty far below a single extreme outlier day, replicating the METFORMIN - PL 500 mg. report', async () => {
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const OUTLIER_MED = {
      id: 'm9', code: 'MED-0009', name: 'Metformin PL 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
      price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A9',
      ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 300, usedPrev30: 300,
    };
    // 24 normal real days (100-650 units, within the 91-day window) plus one 11,514-unit
    // outlier day further back (still inside the 180-day peak window) — same shape as the
    // real report.
    const normalQtys = [100, 150, 200, 220, 250, 280, 300, 320, 350, 380, 400, 420, 450, 470, 500, 520, 540, 560, 580, 600, 610, 630, 640, 650];
    const normalRows = normalQtys.map((qty, w) => ({
      type: 'reconcile_hosxp', name: OUTLIER_MED.name, medId: OUTLIER_MED.id, qty: -qty, unit: 'เม็ด', by: 'u1', ts: MONDAY(w),
    }));
    // w=24 -> ~172 days back: inside the 180-day peak window, but outside the 91-day
    // weekday-pattern window (same placement BURST_MED's own single day above uses).
    const outlierRow = {
      type: 'reconcile_hosxp', name: OUTLIER_MED.name, medId: OUTLIER_MED.id, qty: -11514, unit: 'เม็ด', by: 'u1', ts: MONDAY(24),
    };
    fireCollection('meds', [OUTLIER_MED]);
    seedCollection('txs', [...normalRows, outlierRow]);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    await waitFor(() => expect(getLastBatchWrites().length).toBeGreaterThan(0));

    const [write] = getLastBatchWrites();
    expect(write.path).toBe('meds/m9');
    expect(write.data!.peakDayQty).toBe(11514); // raw worst-day figure, kept for awareness
    expect(write.data!.peakDayP90Qty as number).toBeLessThan(700); // the outlier never leaks in
    expect(normalQtys).toContain(write.data!.peakDayP90Qty);
    // Real-world request (follow-up): "แทนที่ volatility (พิมพ์มือ) ด้วยค่าคำนวณจากความแปรปรวนจริง" —
    // see Med.usageCv's own doc comment (types.ts). Computed from the SAME per-day values as
    // peakDayP90Qty above, winsorized at that same p90 figure first (bug fix, second real-world
    // report on this same drug: an unwinsorized CV let the one outlier day dominate both the mean
    // AND the variance, inflating usageCv far beyond what this drug's real day-to-day variation
    // justifies) — still a real, nonzero coefficient of variation given how spread out the 24
    // normal days themselves genuinely are, just no longer blown up by the 25th (outlier) one.
    const p90 = write.data!.peakDayP90Qty as number;
    const winsorized = [...normalQtys, 11514].map((v) => Math.min(v, p90));
    expect(write.data!.usageCv as number).toBe(Math.round(coefficientOfVariation(winsorized) * 1000) / 1000);
    expect(write.data!.usageCv as number).toBeGreaterThan(0);
  });
});

// Regression test for a read-volume fix: analyzeWeekdayUsage() used to query Firestore with
// `where('type','==','reconcile_hosxp')` — the server itself excluded every other tx type.
// Bounding the query by `ts` range instead (fetchTxsAfter(), see this function's own "Bug fix
// (Firestore read volume)" comment, AppContext.tsx) means the query can no longer filter by
// type server-side, so a client-side `if (x.type !== 'reconcile_hosxp') return;` check has to
// do that job now instead. Locks in that a large non-reconcile tx in the SAME window (a normal
// transfer/receive/adjust, all of which are now fetched too) never leaks into the peak-day or
// weekday-pattern numbers.
describe('analyzeWeekdayUsage — tx-type filtering regression', () => {
  it('ignores a non-reconcile_hosxp tx row even with a large qty in the same lookback window', async () => {
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [BURST_MED]);
    seedCollection('txs', [
      ...burstRows,
      // A transfer_to_floor row for the SAME med, same window, with a qty far larger than the
      // real 270-unit reconcile peak — if the client-side type guard were missing, this would
      // wrongly become the new peakDayQty/peakDayDate instead of the real HOSxP figure.
      { type: 'transfer_to_floor', name: BURST_MED.name, medId: BURST_MED.id, qty: -9999, unit: 'เม็ด', by: 'u1', ts: MONDAY(1) },
    ]);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    await waitFor(() => expect(getLastBatchWrites().length).toBeGreaterThan(0));

    const [write] = getLastBatchWrites();
    expect(write.path).toBe('meds/m5');
    expect(write.data!.peakDayQty).toBe(270); // the real reconcile_hosxp figure, not 9999
    expect(write.data!.peakDayDate).toBe('2025-09-29');
  });
});

// Follow-up request: "แก้ไข/ยกเลิกรูปแบบที่ตรวจพบเองไม่ได้" — before this, a wrongly-detected
// pattern could only ever clear itself automatically once new data flattened it out on a LATER
// analyzeWeekdayUsage() run; there was no way for an admin to clear one by hand immediately.
function ClearHarness({ medId }: { medId: MedId }) {
  const { clearMedWeekdayPattern } = useApp();
  return <button onClick={() => clearMedWeekdayPattern(medId)}>clear-pattern</button>;
}

describe('clearMedWeekdayPattern — manual override regression', () => {
  it('clears all 4 weekday-pattern fields immediately via a real Firestore write, without waiting for a re-analysis run', async () => {
    const user = userEvent.setup();
    renderWithApp(<ClearHarness medId={asMedId(STALE_MED.id)} />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...STALE_MED, weekdayPattern: [1, 2.5, 1, 1, 1] }]);

    await user.click(screen.getByRole('button', { name: 'clear-pattern' }));
    await waitFor(() => expect(vi.mocked(updateDoc).mock.calls.length).toBeGreaterThan(0));

    const [, data] = vi.mocked(updateDoc).mock.calls[0];
    const fields = data as unknown as Record<string, unknown>;
    expect(Object.keys(fields).sort()).toEqual(['weekdayPattern', 'weekdayPeakDay', 'weekdayPeakFactor', 'weekdayPeakOccurrences'].sort());
    // deleteField() resolves to undefined in the test double — every one of the 4 fields.
    expect(fields.weekdayPeakFactor).toBeUndefined();
    expect(fields.weekdayPeakDay).toBeUndefined();
    expect(fields.weekdayPeakOccurrences).toBeUndefined();
    expect(fields.weekdayPattern).toBeUndefined();
  });
});

// Same immediate-clear escape hatch as clearMedWeekdayPattern above, for the separate
// peakDayQty/peakDayDate signal.
function ClearPeakHarness({ medId }: { medId: MedId }) {
  const { clearMedPeakDay } = useApp();
  return <button onClick={() => clearMedPeakDay(medId)}>clear-peak</button>;
}

describe('clearMedPeakDay — manual override regression', () => {
  it('clears both peak-day fields immediately via a real Firestore write, without waiting for new history to age it out', async () => {
    const user = userEvent.setup();
    renderWithApp(<ClearPeakHarness medId={asMedId(BURST_MED.id)} />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...BURST_MED, peakDayQty: 270, peakDayDate: '2025-09-29', peakDayP90Qty: 270 }]);

    const callsBefore = vi.mocked(updateDoc).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'clear-peak' }));
    await waitFor(() => expect(vi.mocked(updateDoc).mock.calls.length).toBeGreaterThan(callsBefore));

    // Not calls[0] — updateDoc's mock call history isn't reset between tests in this file (the
    // earlier clearMedWeekdayPattern test above already made one), so the LATEST call is this
    // test's own one.
    const [, data] = vi.mocked(updateDoc).mock.calls[vi.mocked(updateDoc).mock.calls.length - 1];
    const fields = data as unknown as Record<string, unknown>;
    // Bug fix (real-world report, METFORMIN - PL 500 mg.): peakDayP90Qty clears alongside the
    // raw peakDayQty/peakDayDate — all 3 derive from the same per-day history, so leaving the
    // percentile figure behind would keep quietly influencing suggestPar() after an admin
    // explicitly dismissed the peak.
    expect(Object.keys(fields).sort()).toEqual(['peakDayDate', 'peakDayP90Qty', 'peakDayQty'].sort());
    // deleteField() resolves to undefined in the test double.
    expect(fields.peakDayQty).toBeUndefined();
    expect(fields.peakDayDate).toBeUndefined();
    expect(fields.peakDayP90Qty).toBeUndefined();
  });
});

// Real-world explanation: "เช้าวันจันทร์จะตัดยอดหน้างานโดยแนบไฟล์ ของวันศุกร์ เสาร์และอาทิตย์ เป็น
// จำนวน 3 วัน" — before coveredFrom/coveredTo existed, a Monday catch-up's whole combined total
// landed on dayKey=isoDate(x.ts) (always Monday's own date), making every regularly-dispensed
// drug look artificially busiest on Mondays even when its REAL per-day usage is perfectly flat.
// ROLLUP_MED has genuinely flat usage (20/day, every real day including weekends) but is
// reconciled the way this hospital actually works: Tue reconciles Monday's single day, Wed
// reconciles Tuesday's, Thu reconciles Wednesday's, Fri reconciles Thursday's (all normal
// single-day reconciles, coveredFrom === coveredTo === the one real day each covers) — and each
// Monday reconciles the PRECEDING Fri+Sat+Sun combined (coveredFrom=that Friday, coveredTo=that
// Sunday, qty = 3× the daily rate). With the fix, Monday's batch spreads its share back onto
// Friday's own weekday bucket (Sat/Sun stay excluded, same as every other weekend day) — every
// weekday ends up with the same flat 20/day average, so no weekdayPeakFactor gets set at all.
const ROLLUP_MED = {
  id: 'm6', code: 'MED-0006', name: 'Omeprazole 20mg', unit: 'แคปซูล', dosageForm: 'แคปซูล',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A6',
  ward: 'opd' as const, noSubstock: false, volatility: 1, used30: 300, usedPrev30: 300,
};
// w=0..7: a normal single-day reconcile the morning after, covering exactly the ONE real day it
// names — unaffected by the fix either way (coveredFrom === coveredTo === its own ts date).
const rollupSingleDayRows = Array.from({ length: 8 }, (_, w) => [
  { type: 'reconcile_hosxp', name: ROLLUP_MED.name, medId: ROLLUP_MED.id, qty: -20, unit: 'แคปซูล', by: 'u1', ts: TUESDAY(w), coveredFrom: isoDate(MONDAY(w)), coveredTo: isoDate(MONDAY(w)) },
  { type: 'reconcile_hosxp', name: ROLLUP_MED.name, medId: ROLLUP_MED.id, qty: -20, unit: 'แคปซูล', by: 'u1', ts: WEDNESDAY(w), coveredFrom: isoDate(TUESDAY(w)), coveredTo: isoDate(TUESDAY(w)) },
  { type: 'reconcile_hosxp', name: ROLLUP_MED.name, medId: ROLLUP_MED.id, qty: -20, unit: 'แคปซูล', by: 'u1', ts: THURSDAY(w), coveredFrom: isoDate(WEDNESDAY(w)), coveredTo: isoDate(WEDNESDAY(w)) },
  { type: 'reconcile_hosxp', name: ROLLUP_MED.name, medId: ROLLUP_MED.id, qty: -20, unit: 'แคปซูล', by: 'u1', ts: FRIDAY(w), coveredFrom: isoDate(THURSDAY(w)), coveredTo: isoDate(THURSDAY(w)) },
]).flat();
// w=1..7 (w=0's catch-up would land on a future Monday beyond the pinned "now" anchor, so it's
// skipped — still comfortably >= MIN_OCC_PER_WEEKDAY): the following Monday's catch-up, covering
// THIS week's Fri+Sat+Sun combined (60 = 20×3), tagged with that Monday's own real ts.
const rollupMondayCatchupRows = Array.from({ length: 7 }, (_, i) => {
  const w = i + 1;
  return { type: 'reconcile_hosxp', name: ROLLUP_MED.name, medId: ROLLUP_MED.id, qty: -60, unit: 'แคปซูล', by: 'u1', ts: MONDAY(w - 1), coveredFrom: isoDate(FRIDAY(w)), coveredTo: isoDate(FRIDAY(w) + 2 * DAY) };
});

describe('analyzeWeekdayUsage — Monday multi-day catch-up regression', () => {
  it('spreads a Monday catch-up batch back across the real days it covers, instead of making every weekday look like Monday', async () => {
    vi.setSystemTime(bangkokNoon(2026, 0, 9));
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [ROLLUP_MED]);
    seedCollection('txs', [...rollupSingleDayRows, ...rollupMondayCatchupRows]);

    await user.click(screen.getByRole('button', { name: 'analyze-weekday' }));
    await waitFor(() => expect(getLastBatchWrites().length).toBeGreaterThan(0));

    const writes = getLastBatchWrites();
    const byPath = Object.fromEntries(writes.map((w) => [w.path, w.data]));
    // Flat real usage every weekday (including Friday's spread share) — no meaningful spike, so
    // NO weekdayPeakFactor write at all. A pre-fix implementation would have attributed the
    // whole 60-unit Monday batch to Monday itself, producing a false ×3 "Monday is busiest"
    // factor here.
    expect(byPath['meds/m6']).toBeDefined();
    expect(byPath['meds/m6']!.weekdayPeakFactor).toBeUndefined();
    // Peak / p90 are measured per REFILL INTERVAL: the shelf is refilled on business mornings, so the Fri–Sun file (60 = what the shelf really had to
    // carry through the weekend) belongs entirely to Friday. (Before, only a third of it landed on Friday and the weekend share was thrown away, while
    // used30 kept all of it — the p90 cap then cut the average rate down below the truth.)
    expect(byPath['meds/m6']!.peakDayQty).toBe(60);
    expect(byPath['meds/m6']!.peakDayP90Qty).toBe(60);
    // …but the day-to-day variability (usageCv) is measured on per-calendar-day shares: flat 20/day is flat — the structural Friday must not read as volatility.
    expect(byPath['meds/m6']!.usageCv).toBe(0);
  });
});
