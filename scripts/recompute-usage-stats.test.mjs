// Script-level test of recompute-usage-stats.mjs against a mocked Firestore: what it actually WRITES to each med (used30 / usedPrev30 / dispenseDays30).
// The script runs main() when imported, so each test mocks firebase-admin, imports it fresh and waits for the final meta/settings write.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const DAY = 86400000;
const NOW = Date.parse('2026-11-25T08:00:00Z'); // Wed 15:00 Bangkok
const bkk = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);

function mockFirebase({ meds, txs, stamp }) {
  const calls = { updates: [], settings: null, stamps: [] };
  const snap = (rows) => ({ size: rows.length, docs: rows.map((r, i) => ({ id: r.id ?? 'd' + i, data: () => r })) });
  vi.doMock('firebase-admin/app', () => ({ initializeApp: vi.fn(), cert: vi.fn((x) => x) }));
  vi.doMock('firebase-admin/firestore', () => ({
    FieldValue: { delete: () => '__delete__' },
    getFirestore: () => ({
      doc: (path) => ({ get: async () => ({ data: () => stamp }), set: async (d) => { calls.stamps.push([path, d]); } }),
      batch: () => ({ update: (ref, data) => calls.updates.push({ path: ref.path, data }), commit: async () => {} }),
      collection: (name) => {
        const chain = {
          where() { return chain; }, orderBy() { return chain; }, limit() { return chain; },
          get: async () => snap(name === 'meds' ? meds : name === 'txs' ? txs : []),
          doc: (id) => ({ path: name + '/' + id, set: async (d) => { if (name === 'meta' && id === 'settings') calls.settings = d; }, get: async () => ({ data: () => ({}) }) }),
        };
        return chain;
      },
    }),
  }));
  return calls;
}

async function run(setup) {
  vi.resetModules();
  const calls = mockFirebase(setup);
  calls.autoPar = vi.fn(setup.autoPar ?? (async () => '')); // tested on its own: src/autoParScript.test.ts
  vi.doMock('./auto-par.mjs', () => ({ runAutoPar: calls.autoPar, loadAppModule: (entry) => (entry.includes('undoneCuts') ? import('../src/utils/undoneCuts') : import('../src/utils/refillIntervals')) })); // esbuild does not run under jsdom; src/autoParScript.test.ts bundles for real
  calls.parModel = vi.fn(setup.parModel ?? (async () => ''));
  vi.doMock('./par-model.mjs', () => ({ runOutflow: async () => '–', runParModel: calls.parModel }));
  vi.doMock('./tx-archive.mjs', () => ({ loadTxRows: async () => setup.txs })); // src/txArchiveScript.test.ts
  await import('./recompute-usage-stats.mjs');
  await vi.waitFor(() => expect(calls.settings).not.toBeNull(), { timeout: 3000 });
  return calls;
}

describe('recompute-usage-stats.mjs — what gets written to each med', () => {
  beforeEach(() => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((c) => { throw new Error('process.exit(' + c + ')'); });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const med = { id: 'a', name: 'Paracetamol', active: true, unit: 'เม็ด', floor: 100 };
  const fwd = (qty, daysAgo, extra = {}) => ({ type: 'reconcile_hosxp', name: med.name, medId: 'a', qty, ts: NOW - daysAgo * DAY, coveredFrom: bkk(NOW - daysAgo * DAY), coveredTo: bkk(NOW - daysAgo * DAY), ...extra });

  it('the morning job makes up for a nightly run that has not come, and whichever is second does nothing', async () => {
    process.argv.push('--once-a-day');
    try {
      const late = await run({ meds: [med], txs: [fwd(-10, 1)], stamp: { usage: { result: 'done', ranAt: NOW - DAY } } }); // yesterday's
      await vi.waitFor(() => expect(late.stamps).toEqual([['meta/notifyStatus', { usage: { ranAt: expect.any(Number), result: expect.any(String) } }]]), { timeout: 3000 });
      const again = await run({ meds: [med], txs: [], stamp: { usage: { result: 'failed', ranAt: NOW - 1000 } } }); expect(again.settings).not.toBeNull(); // a failed one is tried again
      const done = mockFirebase({ meds: [med], txs: [], stamp: { usage: { result: 'done', ranAt: Date.parse('2026-11-25T00:10:00+07:00') } } });
      vi.resetModules(); await import('./recompute-usage-stats.mjs'); await new Promise((r) => setTimeout(r, 50));
      expect(done.updates).toEqual([]); expect(done.settings).toBeNull(); expect(done.stamps).toEqual([]);
    } finally { process.argv.pop(); process.exitCode = 0; }
  });

  it('sums the 30/60-day windows, ignores other tx types, counts distinct dispensing days', async () => {
    const calls = await run({ meds: [med], txs: [
      fwd(-10, 1), fwd(-20, 2), fwd(-3, 2), // two rows on the same day = one day
      fwd(-50, 40),                         // previous 30-day window
      { type: 'transfer_to_floor', name: med.name, medId: 'a', qty: -100, ts: NOW - DAY }, // never counted
    ] });
    const w = calls.updates.find((u) => u.path === 'meds/a').data;
    expect(w.used30).toBe(33);
    expect(w.usedPrev30).toBe(50);
    expect(w.dispenseDays30).toBe(2);
  });

  it('runs the automatic Min/Max last, on the covered days; its failure turns the job red but the usage figures are saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = await run({ meds: [med], txs: [fwd(-10, 1)], autoPar: async () => { throw new Error('boom'); } });
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    process.exitCode = undefined;
    expect(calls.settings).toMatchObject({ usageStatsRecomputedAt: NOW });
    expect(calls.updates.some((u) => u.path === 'meds/a' && u.data.used30 === 10)).toBe(true);
    expect(calls.autoPar.mock.calls[0][1]).toEqual([bkk(NOW - DAY)]);
  });

  it('runs the nightly Min/Max model before the weekly update, on every active drug; without it the update still runs on last night\'s model', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = await run({ meds: [med, { ...med, id: 'b', name: 'Off', active: false }], txs: [fwd(-10, 1)], parModel: async () => { throw new Error('boom'); } });
    await vi.waitFor(() => expect(calls.autoPar).toHaveBeenCalled());
    const [, drugs, perDay] = calls.parModel.mock.calls[0];
    expect(drugs.map((d) => [d.med.id, d.key])).toEqual([['a', 'name:Paracetamol']]); expect([...perDay.get('name:Paracetamol')]).toEqual([[bkk(NOW - DAY), 10]]);
    expect(calls.parModel.mock.invocationCallOrder[0]).toBeLessThan(calls.autoPar.mock.invocationCallOrder[0]);
    expect(process.exitCode).toBe(1); process.exitCode = undefined;
  });

  it('a renamed drug keeps its history', async () => {
    const calls = await run({ meds: [{ ...med, name: 'Paracetamol 500 mg (ชื่อใหม่)' }], txs: [fwd(-10, 1), fwd(-20, 2)] });
    expect(calls.updates.find((u) => u.path === 'meds/a').data).toMatchObject({ used30: 30, dispenseDays30: 2 });
  });

  it('prefers reportedQty (the real HOSxP amount) over the floor-clamped qty', async () => {
    const calls = await run({ meds: [med], txs: [fwd(-5, 1, { reportedQty: 20 })] });
    expect(calls.updates.find((u) => u.path === 'meds/a').data.used30).toBe(20);
  });

  it('a cancelled deduction nets to zero and leaves no dispensing day behind', async () => {
    const calls = await run({ meds: [med], txs: [
      fwd(-5, 3),
      fwd(5, 2, { reportedQty: -5, coveredFrom: bkk(NOW - 3 * DAY), coveredTo: bkk(NOW - 3 * DAY), reason: 'ย้อนการตัดยอด HOSxP' }), // its reversal
      fwd(-7, 1),
    ] });
    const w = calls.updates.find((u) => u.path === 'meds/a').data;
    expect(w.used30).toBe(7);
    expect(w.dispenseDays30).toBe(1); // only the live day
  });

  it('never writes a negative rate when a cancellation lands in a later window than its original', async () => {
    const calls = await run({ meds: [med], txs: [
      fwd(-50, 40),
      fwd(50, 1, { reportedQty: -50, coveredFrom: bkk(NOW - 40 * DAY), coveredTo: bkk(NOW - 40 * DAY), reason: 'ย้อนการตัดยอด HOSxP' }),
    ] });
    const w = calls.updates.find((u) => u.path === 'meds/a').data;
    expect(w.used30).toBe(0);
    expect(w.usedPrev30).toBe(50);
  });

  it('"ควรนับก่อน": days and units HOSxP dispensed beyond the shelf since the last floor count, last 14 days only', async () => {
    const calls = await run({ meds: [{ ...med, lastCountTs: NOW - 10 * DAY }], txs: [
      fwd(-5, 1, { reportedQty: 20 }), fwd(0, 3, { reportedQty: 8 }), fwd(-9, 2), // short 15 and 8; the middle one was fully covered
      fwd(-1, 12, { reportedQty: 90 }), // before the last count
    ] });
    const w = calls.updates.find((u) => u.path === 'meds/a').data;
    expect(w.shortDays14).toBe(2);
    expect(w.shortQty14).toBe(23);
    expect(w.shortLastTs).toBe(NOW - 1 * DAY);
  });

  it('removes the figures once there is nothing short any more, and never adds empty ones', async () => {
    const calls = await run({ meds: [{ ...med, shortDays14: 3, shortQty14: 9, shortLastTs: 1 }, { ...med, id: 'b', name: 'B' }], txs: [fwd(-5, 1)] });
    const w = calls.updates.find((u) => u.path === 'meds/a').data;
    expect('shortDays14' in w).toBe(true);
    expect(typeof w.shortDays14).not.toBe('number'); // FieldValue.delete()
    expect('shortDays14' in calls.updates.find((u) => u.path === 'meds/b').data).toBe(false);
  });

  it('keeps same-named OPD/IPD twins separate (aggregates by medId, not name)', async () => {
    const twin = { ...med, id: 'b' };
    const calls = await run({ meds: [med, twin], txs: [fwd(-10, 1), { ...fwd(-4, 1), medId: 'b' }] });
    expect(calls.updates.find((u) => u.path === 'meds/a').data.used30).toBe(10);
    expect(calls.updates.find((u) => u.path === 'meds/b').data.used30).toBe(4);
  });

  it('weekend dispensing attached on Monday: a Fri–Sun file is the Friday refill interval (peak/p90), but usageCv is measured on per-day shares', async () => {
    // NOW = Wed 2026-11-25. Previous week: Mon 16 … Thu 19 single-day files (20 each), Fri 20 + Sat 21 + Sun 22 attached Monday 23 as ONE file of 26 (20 + 3 + 3).
    const day = (iso) => Date.parse(iso + 'T09:00:00+07:00');
    const single = (iso) => ({ type: 'reconcile_hosxp', name: med.name, medId: 'a', qty: -20, ts: day(iso), coveredFrom: iso, coveredTo: iso });
    const calls = await run({ meds: [med], txs: [
      single('2026-11-16'), single('2026-11-17'), single('2026-11-18'), single('2026-11-19'),
      { type: 'reconcile_hosxp', name: med.name, medId: 'a', qty: -26, ts: day('2026-11-23'), coveredFrom: '2026-11-20', coveredTo: '2026-11-22' },
    ] });
    const peak = calls.updates.map((u) => u.data).find((d) => d.peakDayQty !== undefined);
    expect(peak.peakDayQty).toBe(26);            // all of the weekend file on Friday
    expect(peak.peakDayDate).toBe('2026-11-20');
    expect(peak.usageCv).toBe(0);                // flat 20/day is flat — the structural Friday is not volatility
  });

  it('stamps meta/settings.usageStatsRecomputedAt', async () => {
    const calls = await run({ meds: [med], txs: [] });
    expect(calls.settings.usageStatsRecomputedAt).toBe(NOW);
  });
});
