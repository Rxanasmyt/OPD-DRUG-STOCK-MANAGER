// Script-level test of collect-daily-metrics.mjs against a mocked Firestore: the dailyMetrics doc it writes for a backfilled date.
// Focus: dispensedQty / reconciledToday when a HOSxP import was undone ("ย้อนการตัดยอด": reversal row = positive qty + NEGATIVE reportedQty).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const DATE = '2026-11-24';
const DAY_START = Date.parse(DATE + 'T00:00:00+07:00');

function mockFirebase({ txs, meds = [] }) {
  const calls = { metrics: null };
  const snap = (rows) => ({ size: rows.length, empty: rows.length === 0, docs: rows.map((r, i) => ({ id: 'd' + i, data: () => r })) });
  vi.doMock('./auto-par.mjs', () => ({ loadAppModule: () => import('../src/store/selectors') })); // esbuild does not run under jsdom; src/autoParScript.test.ts bundles for real
  vi.doMock('firebase-admin/app', () => ({ initializeApp: vi.fn(), cert: vi.fn((x) => x) }));
  vi.doMock('firebase-admin/firestore', () => ({
    Timestamp: { fromMillis: (ms) => ms },
    FieldValue: { delete: () => '__delete__' },
    getFirestore: () => ({
      collection: (name) => {
        const chain = {
          where() { return chain; }, orderBy() { return chain; }, limit() { return chain; },
          get: async () => snap(name === 'txs' ? txs : name === 'meds' ? meds : []),
          doc: (id) => ({ set: async (d) => { if (name === 'dailyMetrics') calls.metrics = { id, ...d }; }, get: async () => ({ exists: false, data: () => ({}) }) }),
        };
        return chain;
      },
    }),
  }));
  return calls;
}

async function run(txs, meds) {
  vi.resetModules();
  const calls = mockFirebase({ txs, meds });
  await import('./collect-daily-metrics.mjs');
  await vi.waitFor(() => expect(calls.metrics).not.toBeNull(), { timeout: 3000 });
  return calls.metrics;
}

describe('collect-daily-metrics.mjs — reconcile figures', () => {
  beforeEach(() => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.argv = ['node', 'x', '--date=' + DATE];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((c) => { throw new Error('process.exit(' + c + ')'); });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  const cov = { coveredFrom: DATE, coveredTo: DATE };
  const fwd = (qty, extra = {}) => ({ type: 'reconcile_hosxp', name: 'A', medId: 'a', qty, unit: 'เม็ด', ts: DAY_START + 3600000, ...cov, ...extra });
  const rev = (reported) => fwd(-reported * -1, { reportedQty: -reported, reason: 'ย้อนการตัดยอด HOSxP', ts: DAY_START + 7200000 });

  it('a day with one HOSxP deduction: reconciledToday true, dispensedQty = the amount', async () => {
    const m = await run([fwd(-12)]);
    expect(m.reconciledToday).toBe(true);
    expect(m.dispensedQty).toBe(12);
  });

  it('prefers reportedQty over the floor-clamped qty', async () => {
    const m = await run([fwd(-5, { reportedQty: 30 })]);
    expect(m.dispensedQty).toBe(30);
  });

  it('a deduction that was undone the same day: dispensedQty nets to 0 and the day is NOT reconciled', async () => {
    const m = await run([fwd(-12), rev(12)]);
    expect(m.dispensedQty).toBe(0);
    expect(m.reconciledToday).toBe(false);
  });

  it('undone then re-imported: reconciled again', async () => {
    const m = await run([fwd(-12), rev(12), fwd(-12, { ts: DAY_START + 10800000 })]);
    expect(m.reconciledToday).toBe(true);
    expect(m.dispensedQty).toBe(12);
  });

  it('shelfWrongCount: drugs in use whose shelf proved too low since the last count (same rule as shelfAccuracy)', async () => {
    const b = { active: true, name: 'A', unit: 'x', price: 1, floor: 5, parFloor: 10, parSub: 0, used30: 9, shortDays14: 2, shortLastTs: 1000 };
    const m = await run([], [b, { ...b, lastCountTs: 2000 }, { ...b, used30: 0 }, { ...b, active: false }, { ...b, shortDays14: undefined }]);
    expect(m.usedMedCount).toBe(3);
    expect(m.shelfWrongCount).toBe(1);
  });

  it('stockoutUnsure: of the shelves at 0, those HOSxP proved to be a wrong record', async () => {
    const z = { active: true, name: 'A', unit: 'x', price: 1, floor: 0, parFloor: 10, parSub: 0, used30: 9 }, wrong = { shortDays14: 2, shortLastTs: 1000 };
    const m = await run([], [z, { ...z, ...wrong }, { ...z, ...wrong, lastCountTs: 2000 }, { ...z, ...wrong, floor: 5 }, { ...z, used30: 0 }]);
    expect(m).toMatchObject({ stockoutCount: 3, stockoutUnsure: 1, shelfWrongCount: 2 });
  });

  it('no HOSxP rows at all: reconciledToday false', async () => {
    const m = await run([]);
    expect(m.reconciledToday).toBe(false);
    expect(m.dispensedQty).toBe(0);
  });

  it('counts real count discrepancies, not undo rows (cancelled count / cancelled refill)', async () => {
    const c = (qty, extra = {}) => ({ type: 'count', name: 'A', medId: 'a', qty, unit: 'เม็ด', reason: 'นับสต็อกหน้างานประจำรอบ', loc: 'floor', ts: DAY_START + 3600000, ...extra });
    const m = await run([
      c(-20),
      c(0),
      c(20, { reason: '↩ ยกเลิกรายการคืน · นับสต็อกหน้างานประจำรอบ', note: '#x · ย้อนยอดหน้างานกลับ 20 เม็ด' }),
      c(500, { reason: '↩ ยกเลิกรายการคืน · ', note: '#y · ยกเลิกเติมหน้างาน', loc: 'substock' }),
      c(-500, { reason: '↩ ยกเลิกรายการคืน · ', note: '#y · ยกเลิกเติมหน้างาน' }),
    ]);
    expect(m.countDiscrepancyCount).toBe(1);
  });
});

// GitHub started the run of 2 Dec 2026 more than a day late: it worked out 3 Dec, and the 2nd kept the zeros of its first minutes.
describe('collect-daily-metrics.mjs — days left unfinished', () => {
  const at = (iso) => Date.parse(iso + '+07:00');
  const store = {};
  async function night(nowIso, { txs, days }) {
    vi.resetModules(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(at(nowIso)));
    store.txs = txs; store.dailyMetrics = Object.fromEntries(days.map((d) => [d.date, d])); let writes = 0;
    vi.doMock('./auto-par.mjs', () => ({ loadAppModule: () => import('../src/store/selectors') }));
    vi.doMock('firebase-admin/app', () => ({ initializeApp: vi.fn(), cert: vi.fn((x) => x) }));
    vi.doMock('firebase-admin/firestore', () => ({ Timestamp: {}, FieldValue: {}, getFirestore: () => ({ collection: (name) => {
      const q = (f) => ({
        where: (k, op, v) => q([...f, [k, op, v]]),
        get: async () => { const rows = (name === 'txs' ? store.txs : name === 'dailyMetrics' ? Object.values(store.dailyMetrics) : []).filter((r) => f.every(([k, op, v]) => (op === '>=' ? r[k] >= v : op === '<' ? r[k] < v : r[k] === v))); return { size: rows.length, docs: rows.map((r, i) => ({ id: 'd' + i, data: () => r })) }; },
        doc: (id) => ({ set: async (d) => { store[name][id] = d; writes++; }, get: async () => ({ exists: false, data: () => ({}) }) }),
      });
      return q([]);
    } }) }));
    process.argv = ['node', 'x'];
    await import('./collect-daily-metrics.mjs');
    await vi.waitFor(() => expect(writes).toBeGreaterThan(0), { timeout: 3000 }); await new Promise((r) => setTimeout(r, 60));
    return { days: store.dailyMetrics, writes };
  }
  beforeEach(() => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation((c) => { throw new Error('process.exit(' + c + ')'); });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  const cut = (iso, q) => ({ type: 'reconcile_hosxp', name: 'A', medId: 'a', qty: -q, by: 'x', ts: at(iso + 'T08:49:00') });
  const day = (date, takenAt, o = {}) => ({ date, generatedAt: at(takenAt), totalStockValue: 777, stockoutMedIds: ['z'], dispensedQty: 0, txCount: 0, reconciledToday: false, ...o });

  it('works out the day again from its records, keeps the stock figures taken that day, and leaves finished days alone', async () => {
    const done = day('2026-12-01', '2026-12-02T21:19:00', { dispensedQty: 5 });
    const { days, writes } = await night('2026-12-04T01:38:00', { txs: [cut('2026-12-02', 40), cut('2026-12-03', 7)], days: [done, day('2026-12-02', '2026-12-02T00:03:00')] });
    expect(days['2026-12-03']).toMatchObject({ dispensedQty: 7, reconciledToday: true });
    expect(days['2026-12-02']).toMatchObject({ dispensedQty: 40, txCount: 1, activeUserCount: 1, reconciledToday: true, totalStockValue: 777, stockoutMedIds: ['z'] });
    expect(days['2026-12-02'].generatedAt).toBeGreaterThanOrEqual(at('2026-12-04T01:38:00'));
    expect(days['2026-12-01']).toBe(done);
    expect(writes).toBe(2);
    const next = await night('2026-12-05T01:38:00', { txs: store.txs, days: Object.values(days) });
    expect(next.writes).toBe(1); // nothing left to finish
  });
  it('a recent day with no figures at all is added; the running day is not touched', async () => {
    const running = day('2026-12-05', '2026-12-05T00:01:00');
    const { days } = await night('2026-12-05T01:38:00', { txs: [cut('2026-12-03', 9)], days: [day('2026-12-02', '2026-12-03T01:00:00'), running] });
    expect(days['2026-12-03']).toMatchObject({ date: '2026-12-03', dispensedQty: 9, reconciledToday: true });
    expect(days['2026-12-05']).toBe(running);
    expect(Object.keys(days).sort()).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']); // nothing before the first day on record
  });
});
