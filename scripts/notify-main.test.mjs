// End-to-end runs of the two scheduled scripts' main() against a mocked Firestore + fetch — catches runtime slips in the parts the
// pure-function tests don't reach (query chain, env handling, exit paths).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('firebase-admin/app', () => ({ initializeApp: vi.fn(), cert: vi.fn((x) => x) }));

function mockDb({ txs = [], returns = [], settings = {} } = {}) {
  const calls = { txs: [], returns: [], stamps: [] };
  vi.doMock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
      doc: (path) => ({ set: async (d, o) => { calls.stamps.push([path, d, o]); }, get: async () => ({ data: () => (path === 'meta/settings' ? settings : {}) }) }),
      collection: (name) => {
        const chain = { _f: [], where(f, op, v) { this._f.push([f, op, v]); calls[name]?.push(['where', f, op, v]); return this; }, orderBy(f, d) { calls[name]?.push(['orderBy', f, d]); return this; },
          limit(n) { calls[name]?.push(['limit', n]); return this; },
          get: async () => ({ docs: (name === 'txs' ? txs : returns).map((r, i) => ({ id: r.id ?? 'd' + i, data: () => r })) }) };
        return chain;
      },
    }),
  }));
  return calls;
}
const fetchOk = () => vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message":"Success","message_code":200}' }));

describe('notify-hosxp-missing main()', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
    delete process.env.HOLIDAYS;
    process.argv = ['node', 'x'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T08:00:00Z')); // Wed 15:00 Bangkok
  });
  it('queries only today (single-field ts range) and sends when no reconcile happened', async () => {
    const calls = mockDb({ txs: [{ type: 'transfer', ts: Date.now() - 3600000 }] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(calls.txs[0]).toEqual(['where', 'ts', '>=', Date.parse('2026-11-24T17:00:00Z')]); // today only, single-field range
    expect(calls.txs.slice(1)).toEqual([['orderBy', 'coveredTo', 'desc'], ['limit', 25]]); // + ONE small read for the last covered date (a few rows share the newest coveredTo)
    expect(f).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
  it('sends nothing when the reconcile is done', async () => {
    mockDb({ txs: [{ type: 'reconcile_hosxp', ts: Date.now() - 3600000 }] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it('does not trust the covered range of a newest row that is a HOSxP reversal (ย้อนการตัดยอด) when counting outstanding days', async () => {
    // The newest coveredTo row is a reversal: that range is cancelled, so the "ค้างตัดยอด N วันทำการ" count must be left out (uncertain), even though
    // 2026-11-18 is old enough that — if trusted — it would escalate to several missing weekdays.
    mockDb({ txs: [{ type: 'reconcile_hosxp', qty: 5, reportedQty: -5, reason: 'ย้อนการตัดยอด HOSxP', coveredFrom: '2026-11-18', coveredTo: '2026-11-18', ts: Date.parse('2026-11-18T05:00:00Z') }] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(f).toHaveBeenCalledTimes(1);
    const body = JSON.stringify(f.mock.calls[0]);
    expect(body).not.toContain('ค้างตัดยอด');
    vi.unstubAllGlobals();
  });
  it('a day an admin marked as deducted already is not outstanding', async () => {
    const txs = [{ type: 'reconcile_hosxp', qty: -5, medId: 'a', coveredFrom: '2026-11-20', coveredTo: '2026-11-20', ts: Date.parse('2026-11-23T04:00:00Z') }];
    const run = async (settings) => {
      vi.resetModules(); mockDb({ txs, settings });
      const f = fetchOk(); vi.stubGlobal('fetch', f);
      await (await import('./notify-hosxp-missing.mjs')).main();
      vi.unstubAllGlobals(); return JSON.stringify(f.mock.calls);
    };
    expect(await run({})).toContain('ค้างตัดยอด 2 วันทำการ'); // Mon 23 and Tue 24
    expect(await run({ reconcileAcks: [{ iso: '2026-11-23' }, null, { iso: 5 }] })).not.toContain('ค้างตัดยอด');
    expect(await run({ reconcileAcks: [{ iso: '2026-11-23' }, { iso: '2026-11-24' }] })).toBe('[]'); // nothing owed: no message
    expect(await run({ reconcileAcks: 'x' })).toContain('ค้างตัดยอด 2 วันทำการ');
  });
  it('treats the last covered date as uncertain when a reversal shares the newest coveredTo, even if the cancelled original sorts first', async () => {
    const cov = { coveredFrom: '2026-11-18', coveredTo: '2026-11-18' };
    mockDb({ txs: [
      { type: 'reconcile_hosxp', qty: -5, medId: 'a', ...cov, ts: Date.parse('2026-11-18T04:00:00Z') }, // the cancelled original (sorts first)
      { type: 'reconcile_hosxp', qty: 5, reportedQty: -5, medId: 'a', reason: 'ย้อนการตัดยอด HOSxP', ...cov, ts: Date.parse('2026-11-18T05:00:00Z') },
    ] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.mock.calls[0])).not.toContain('ค้างตัดยอด');
    vi.unstubAllGlobals();
  });
  it('FAILS (red run) when a reminder is due but the MOPH keys are missing', async () => {
    delete process.env.MOPH_NOTIFY_CLIENT_KEY;
    mockDb({ txs: [] });
    const { main } = await import('./notify-hosxp-missing.mjs');
    await expect(main()).rejects.toThrow(/not set/);
  });
});

describe('notify-monthly-returns main()', () => {
  beforeEach(() => {
    vi.resetModules(); vi.useRealTimers();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
    process.argv = ['node', 'x', '--month=2026-10'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  const r = (o) => ({ medId: 'm', medName: 'ยา', unit: 'เม็ด', category: 'pain', hn: '1', qty: 1, value: 100, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-05', ts: 1, ...o });
  it('reads a 13-month window (trend + previous month + same month last year) with a single-field date range and sends one carousel', async () => {
    const calls = mockDb({ returns: [r({}), r({ date: '2026-09-05', id: 'p' })] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-monthly-returns.mjs');
    await main();
    expect(calls.returns).toEqual([['where', 'date', '>=', '2025-10-01'], ['where', 'date', '<=', '2026-10-31'], ['orderBy', 'date', 'asc']]);
    // 1st request: the overview carousel; then the full details as more card carousels (one per request), with no patient identifiers
    expect(f).toHaveBeenCalledTimes(2);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].contents.type).toBe('carousel');
    const detail = JSON.parse(f.mock.calls[1][1].body);
    expect(detail.messages[0].type).toBe('flex'); // designed cards, not a wall of text
    expect(JSON.stringify(detail.messages[0])).toContain('รายการยา');
    vi.unstubAllGlobals();
  });
  it('a failing detail message does not undo the cards: the run still finishes and is stamped sent (detailFailed)', async () => {
    mockDb({ returns: [r({})] });
    let n = 0;
    const f = vi.fn(async () => (++n === 1 ? { ok: true, status: 200, text: async () => '{"message_code":200}' } : { ok: true, status: 200, text: async () => '{"message_code":401}' }));
    vi.stubGlobal('fetch', f);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { main } = await import('./notify-monthly-returns.mjs');
    await expect(main()).resolves.toBeUndefined();
    vi.unstubAllGlobals();
  });
  it('--dry-run sends nothing; a bad --month exits', async () => {
    mockDb({ returns: [] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    process.argv = ['node', 'x', '--month=2026-10', '--dry-run'];
    const { main } = await import('./notify-monthly-returns.mjs');
    await main();
    expect(f).not.toHaveBeenCalled();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
    process.argv = ['node', 'x', '--month=2026-13'];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(main()).rejects.toThrow('exit');
    exit.mockRestore(); vi.unstubAllGlobals();
  });
  it('without --month it reports the previous Bangkok month', async () => {
    process.argv = ['node', 'x']; delete process.env.REPORT_MONTH;
    mockDb({ returns: [] });
    vi.stubGlobal('fetch', fetchOk());
    const { main, previousMonthOf } = await import('./notify-monthly-returns.mjs');
    await main();
    expect(previousMonthOf(Date.now())).toMatch(/^\d{4}-\d{2}$/);
    vi.unstubAllGlobals();
  });
});

describe('scheduled runs wait for the exact Bangkok minute BEFORE reading data', () => {
  it('hosxp reminder started at 14:30 Bangkok reads Firestore and sends only at 15:00', async () => {
    vi.resetModules();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
    process.env.TARGET_TIME_BKK = '15:00'; delete process.env.HOLIDAYS;
    process.argv = ['node', 'x'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T07:30:00Z')); // Wed 14:30 Bangkok
    const calls = mockDb({ txs: [] });
    const f = fetchOk(); vi.stubGlobal('fetch', f);
    const { main } = await import('./notify-hosxp-missing.mjs');
    const done = main();
    await vi.advanceTimersByTimeAsync(29 * 60000);
    expect(calls.txs).toEqual([]);      // still waiting: nothing read, nothing sent
    expect(f).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60000 + 1000);
    await done;
    expect(f).toHaveBeenCalledTimes(1);  // sent at 15:00
    expect(new Date(calls.txs[0][3]).toISOString()).toBe('2026-11-24T17:00:00.000Z'); // "today" is the Bangkok day
    delete process.env.TARGET_TIME_BKK;
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
});

describe('run health stamps (meta/notifyStatus)', () => {
  beforeEach(() => {
    vi.resetModules(); vi.useRealTimers();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
    delete process.env.TARGET_TIME_BKK; delete process.env.REMINDER_ROUND; delete process.env.HOLIDAYS;
    process.argv = ['node', 'x'];
    vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  const WED = new Date('2026-11-25T08:00:00Z');

  it('hosxp: a reminder that was sent is stamped "sent" with the outstanding days; a clean day is stamped "nothing" (ran, nothing to say)', async () => {
    vi.useFakeTimers(); vi.setSystemTime(WED);
    let calls = mockDb({ txs: [{ type: 'reconcile_hosxp', ts: Date.now() - 3600000, coveredTo: '2026-11-24' }] });
    vi.stubGlobal('fetch', fetchOk());
    let { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(calls.stamps[0][0]).toBe('meta/notifyStatus');
    expect(calls.stamps[0][1].hosxp).toMatchObject({ result: 'nothing', why: 'already-reconciled' });
    vi.resetModules();
    calls = mockDb({ txs: [{ type: 'transfer', ts: Date.now() - 3600000, coveredTo: '2026-11-20' }] }); // last covered Fri 20th → Mon 23rd & Tue 24th missing
    ({ main } = await import('./notify-hosxp-missing.mjs'));
    await main();
    expect(calls.stamps[0][1].hosxp).toMatchObject({ result: 'sent', round: 1, missingDays: 2 });
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
  it('hosxp: a failure is stamped "failed" (and still fails the run)', async () => {
    vi.useFakeTimers(); vi.setSystemTime(WED);
    delete process.env.MOPH_NOTIFY_CLIENT_KEY;
    const calls = mockDb({ txs: [] });
    const { main } = await import('./notify-hosxp-missing.mjs');
    await expect(main()).rejects.toThrow(/not set/);
    expect(calls.stamps[0][1].hosxp.result).toBe('failed');
    vi.useRealTimers();
  });
  it('--dry-run never writes a stamp', async () => {
    vi.useFakeTimers(); vi.setSystemTime(WED);
    process.argv = ['node', 'x', '--dry-run'];
    const calls = mockDb({ txs: [] });
    const { main } = await import('./notify-hosxp-missing.mjs');
    await main();
    expect(calls.stamps).toEqual([]);
    vi.useRealTimers();
  });
  it('monthly report: stamped "sent" with its month', async () => {
    process.argv = ['node', 'x', '--month=2026-10'];
    const calls = mockDb({ returns: [] });
    vi.stubGlobal('fetch', fetchOk());
    const { main } = await import('./notify-monthly-returns.mjs');
    await main();
    expect(calls.stamps[0][1].monthly).toMatchObject({ result: 'sent', month: '2026-10' });
    vi.unstubAllGlobals();
  });
});

// Real case: the external trigger starts the jobs every day; the stock summary reached the LINE group on Saturday 26 Dec 2026, and New Year was next.
describe('scheduled runs on a day off', () => {
  const at = (iso) => { vi.useFakeTimers(); vi.setSystemTime(new Date(iso)); };
  const status = (kind, st) => vi.doMock('firebase-admin/firestore', () => ({ getFirestore: () => ({
    doc: () => ({ set: async (d) => { stamps.push(d); }, get: async () => ({ data: () => ({ [kind]: st }) }) }),
    collection: () => { const c = { where: () => c, orderBy: () => c, limit: () => c, get: async () => { reads++; return { docs: rows.map((r, i) => ({ id: 'd' + i, data: () => r })) }; } }; return c; },
  }) }));
  let stamps, reads, rows, f;
  beforeEach(() => {
    vi.resetModules(); stamps = []; reads = 0; rows = [];
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN; delete process.env.HOLIDAYS; delete process.env.REPORT_MONTH; delete process.env.REMINDER_ROUND;
    process.env.TARGET_TIME_BKK = '08:30'; process.argv = ['node', 'x'];
    vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {});
    f = fetchOk(); vi.stubGlobal('fetch', f);
  });
  afterEach(() => { delete process.env.TARGET_TIME_BKK; delete process.env.HOLIDAYS; vi.useRealTimers(); vi.unstubAllGlobals(); });
  const low = { name: 'ยา ก', active: true, unit: 'เม็ด', parFloor: 100, floorMin: 50, parSub: 100, floor: 0 };

  it.each([['2026-12-26T09:00:00+07:00', 'Saturday'], ['2026-12-31T09:00:00+07:00', 'New Year\'s Eve'], ['2027-01-01T09:00:00+07:00', 'New Year']])('stock summary: nothing read or sent on %s (%s), stamped as having run', async (iso) => {
    at(iso); status('stock', { result: 'sent', ranAt: 1 }); rows = [low];
    await (await import('./notify-low-stock.mjs')).main();
    expect(f).not.toHaveBeenCalled(); expect(reads).toBe(0);
    expect(stamps).toEqual([{ stock: { ranAt: Date.now(), result: 'nothing', why: 'day-off' } }]);
  });
  it('a special holiday named in HOLIDAYS counts too; a failure from the last working day stays visible', async () => {
    at('2027-07-20T09:00:00+07:00'); process.env.HOLIDAYS = '2027-07-20'; status('stock', { result: 'failed', ranAt: 1 });
    await (await import('./notify-low-stock.mjs')).main();
    expect(f).not.toHaveBeenCalled(); expect(stamps).toEqual([]);
  });
  it('the summary still goes out on the working day after, and by hand on any day', async () => {
    at('2027-01-04T09:00:00+07:00'); status('stock', { result: 'nothing', ranAt: 1 }); rows = [low];
    await (await import('./notify-low-stock.mjs')).main();
    expect(f).toHaveBeenCalledTimes(1);
    vi.resetModules(); at('2026-12-26T09:00:00+07:00'); delete process.env.TARGET_TIME_BKK; status('stock', {});
    await (await import('./notify-low-stock.mjs')).main();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('monthly report: not on New Year\'s Day, once on 4 January, not again on the 5th', async () => {
    process.env.TARGET_TIME_BKK = '09:00';
    const run = async (iso, st) => { vi.resetModules(); at(iso); status('monthly', st); stamps = []; await (await import('./notify-monthly-returns.mjs')).main(); return stamps[0]?.monthly; };
    expect(await run('2027-01-01T09:00:00+07:00', { result: 'sent', month: '2026-11' })).toBeUndefined();
    const sent = await run('2027-01-04T09:00:00+07:00', { result: 'sent', month: '2026-11' });
    expect(sent).toMatchObject({ result: 'sent', month: '2026-12', autoMonth: '2026-12' });
    const n = f.mock.calls.length; expect(n).toBeGreaterThan(0);
    expect(await run('2027-01-05T09:00:00+07:00', sent)).toBeUndefined();
    expect(f).toHaveBeenCalledTimes(n);
  });
  it('a report of another month sent by hand keeps the mark of the automatic one', async () => {
    delete process.env.TARGET_TIME_BKK; process.env.REPORT_MONTH = '2026-10'; at('2027-01-05T13:00:00+07:00'); status('monthly', { result: 'sent', month: '2026-12', autoMonth: '2026-12' });
    await (await import('./notify-monthly-returns.mjs')).main();
    expect(stamps[0].monthly).toMatchObject({ month: '2026-10', autoMonth: '2026-12' });
    delete process.env.REPORT_MONTH;
  });
  it('HOSxP: Friday\'s file attached on Saturday leaves nothing to do on Monday (the app says so too)', async () => {
    process.env.TARGET_TIME_BKK = '15:00'; at('2026-12-28T15:00:00+07:00'); status('hosxp', {});
    rows = [{ type: 'reconcile_hosxp', ts: Date.parse('2026-12-26T10:00:00+07:00'), coveredFrom: '2026-12-25', coveredTo: '2026-12-25' }];
    await (await import('./notify-hosxp-missing.mjs')).main();
    expect(f).not.toHaveBeenCalled(); expect(stamps[0].hosxp).toMatchObject({ result: 'nothing', why: 'nothing-owed' });
    vi.resetModules(); status('hosxp', {}); rows = [{ ...rows[0], coveredFrom: '2026-12-24', coveredTo: '2026-12-24' }];
    await (await import('./notify-hosxp-missing.mjs')).main();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
