import { describe, it, expect, vi } from 'vitest';
import { needsReminder, bkkDayStart, reminderMessage, missingWorkdays, APP_LIVE_FROM_ISO } from './notify-hosxp-missing.mjs';
import { buildAlert, main as alertMain } from './notify-alert.mjs';
import { mophNotify, alertFlex } from './moph-notify.mjs';

// Wed 2026-11-25 08:00 UTC = 15:00 Bangkok
const WED = Date.parse('2026-11-25T08:00:00Z');
const SAT = Date.parse('2026-11-28T08:00:00Z');

describe('HOSxP reminder decision', () => {
  it('reminds on a weekday with no reconcile today', () => {
    expect(needsReminder({ txs: [{ type: 'transfer', ts: WED - 3600000 }], now: WED }).remind).toBe(true);
  });
  it('is silent when a reconcile_hosxp tx exists today (Bangkok date)', () => {
    expect(needsReminder({ txs: [{ type: 'reconcile_hosxp', ts: WED - 3600000 }], now: WED }).reason).toBe('already-reconciled');
    // …but not when that import was undone the same day (reversal row) — the reminder must still go out
    const cov = { medId: 'a', coveredFrom: '2026-01-07', coveredTo: '2026-01-07' };
    const undone = [
      { type: 'reconcile_hosxp', ...cov, qty: -5, ts: WED - 3600000 },
      { type: 'reconcile_hosxp', ...cov, qty: 5, reportedQty: -5, ts: WED - 1800000 },
    ];
    expect(needsReminder({ txs: undone, now: WED }).remind).toBe(true);
  });
  it('a reconcile from YESTERDAY does not count', () => {
    expect(needsReminder({ txs: [{ type: 'reconcile_hosxp', ts: WED - 26 * 3600000 }], now: WED }).remind).toBe(true);
  });
  it('uses the Bangkok date: 20:00 UTC the day before is already "today" in Bangkok', () => {
    const justAfterMidnightBkk = Date.parse('2026-11-24T18:00:00Z'); // 01:00 on the 25th in Bangkok
    expect(needsReminder({ txs: [{ type: 'reconcile_hosxp', ts: justAfterMidnightBkk }], now: WED }).remind).toBe(false);
  });
  it('is silent on weekends and listed holidays', () => {
    expect(needsReminder({ txs: [], now: SAT }).reason).toBe('weekend');
    expect(needsReminder({ txs: [], now: WED, holidays: ['2026-11-25'] }).reason).toBe('holiday');
  });
  it('a malformed tx with no ts does not crash the check', () => {
    expect(() => needsReminder({ txs: [{ type: 'reconcile_hosxp' }, { type: 'reconcile_hosxp', ts: 'x' }], now: WED })).not.toThrow();
    expect(needsReminder({ txs: [{ type: 'reconcile_hosxp' }], now: WED }).remind).toBe(true);
  });
  it('bkkDayStart is 00:00 Bangkok = 17:00 UTC the previous day', () => {
    expect(new Date(bkkDayStart(WED)).toISOString()).toBe('2026-11-24T17:00:00.000Z');
  });
  it('message names the problem and carries the app button', () => {
    const m = reminderMessage(WED);
    expect(JSON.stringify(m)).toContain('ยังไม่ได้ตัดยอด HOSxP');
    expect(m.contents.footer.contents[0].action.uri).toContain('OPD-DRUG-STOCK-MANAGER');
  });
});

describe('failure alert', () => {
  it('builds a red card with the run link as its button', () => {
    const m = buildAlert({ ALERT_TITLE: 'สำรองข้อมูลล้มเหลว', ALERT_RUN_URL: 'https://github.com/x/y/actions/runs/1' });
    expect(m.altText).toContain('สำรองข้อมูลล้มเหลว');
    expect(m.contents.footer.contents[0].action.uri).toBe('https://github.com/x/y/actions/runs/1');
  });
  it('never throws even when MOPH rejects (must not hide the original failure)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message_code":401}' })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(alertMain({ MOPH_NOTIFY_CLIENT_KEY: 'a', MOPH_NOTIFY_SECRET_KEY: 'b', ALERT_IGNORE_HOURS: '1' })).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    vi.unstubAllGlobals(); err.mockRestore();
  });
  it('without keys it only logs and sends nothing', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await alertMain({});
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('shared MOPH helper', () => {
  it('mophNotify treats message_code 401 as failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message_code":401}' })));
    await expect(mophNotify('a', 'b', [alertFlex({ icon: 'x', title: 't', lines: ['l'] })])).rejects.toThrow(/MOPH Notify failed/);
    vi.unstubAllGlobals();
  });
});

describe('MOPH request timeout', () => {
  it('passes an abort signal so a hung connection fails the run instead of waiting for the job timeout', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message_code":200}' }));
    vi.stubGlobal('fetch', f);
    await mophNotify('a', 'b', [alertFlex({ icon: 'x', title: 't', lines: ['l'] })]);
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    vi.unstubAllGlobals();
  });
});

describe('required keys (a scheduled report that silently sends nothing must fail the run)', () => {
  it('sendIfConfigured({required}) throws without keys, but stays optional for failure alerts', async () => {
    const { sendIfConfigured } = await import('./moph-notify.mjs');
    await expect(sendIfConfigured([], {}, { required: true })).rejects.toThrow(/not set/);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(sendIfConfigured([], {})).resolves.toBe(false);
  });
});

describe('outstanding working days (same rule as the app banner)', () => {
  const TUE = Date.parse('2026-11-24T08:00:00Z'); // Tue 24 Nov, 15:00 Bangkok
  it('national holidays are known without the HOLIDAYS variable', () => {
    const jan4 = Date.parse('2027-01-04T08:00:00Z');
    expect(missingWorkdays('2026-12-30', jan4).n).toBe(0);
    expect(missingWorkdays('2026-12-29', jan4)).toEqual({ n: 1, first: '2026-12-30', last: '2026-12-30' });
    expect(needsReminder({ txs: [], now: Date.parse('2027-01-01T08:00:00Z') })).toEqual({ remind: false, reason: 'holiday' });
  });
  it('nothing outstanding when yesterday is covered', () => { expect(missingWorkdays('2026-11-23', TUE).n).toBe(0); });
  it('Friday\'s file then Tuesday afternoon: Mon (and Tue\'s own file is for yesterday = Mon) → 1 working day', () => {
    expect(missingWorkdays('2026-11-20', TUE)).toEqual({ n: 1, first: '2026-11-23', last: '2026-11-23' });
  });
  it('a week without files skips the weekend', () => {
    const r = missingWorkdays('2026-11-13', TUE); // covered Fri 13th → Mon 16 … Mon 23 = 6 working days
    expect(r).toMatchObject({ n: 6, first: '2026-11-16', last: '2026-11-23' });
  });
  it('listed holidays do not count as missed days', () => {
    expect(missingWorkdays('2026-11-13', TUE, ['2026-11-16', '2026-11-17']).n).toBe(4);
  });
  it('no information → 0 (never claims a delay it cannot prove)', () => { expect(missingWorkdays(null, TUE).n).toBe(0); });
});

describe('reminder wording', () => {
  const NOW = Date.parse('2026-11-24T08:00:00Z');
  const text = (m) => JSON.stringify(m);
  it('round 1 with one day outstanding is the calm orange card', () => {
    const m = reminderMessage(NOW, { round: 1, missing: { n: 1, first: '2026-11-23', last: '2026-11-23' } });
    expect(text(m)).toContain('วันนี้ยังไม่ได้ตัดยอด HOSxP');
    expect(text(m)).not.toContain('วันทำการ');
  });
  it('2+ working days outstanding is escalated: red, count in the title and the date range', () => {
    const m = reminderMessage(NOW, { round: 1, missing: { n: 3, first: '2026-11-19', last: '2026-11-23' } });
    expect(text(m)).toContain('ยังไม่ได้ตัดยอด HOSxP 3 วันทำการ');
    expect(text(m)).toContain('19 พ.ย. – 23 พ.ย.');
    expect(text(m)).toContain('#B71C1C'); // red tone
  });
  it('round 2 says it is the second reminder', () => {
    const m = reminderMessage(Date.parse('2026-11-24T09:30:00Z'), { round: 2 });
    expect(text(m)).toContain('เตือนครั้งที่ 2');
    expect(text(m)).toContain('16:30');
  });
});

describe('stampRun replaces the job entry instead of deep-merging it', () => {
  it('uses mergeFields: [kind] so a stale error from an earlier failed run cannot linger', async () => {
    const { stampRun } = await import('./moph-notify.mjs');
    const set = vi.fn(async () => {});
    await stampRun({ doc: () => ({ set }) }, 'stock', 'sent', { items: 3 });
    expect(set).toHaveBeenCalledTimes(1);
    const [data, opts] = set.mock.calls[0];
    expect(opts).toEqual({ mergeFields: ['stock'] });
    expect(data.stock).toMatchObject({ result: 'sent', items: 3 });
    expect(data.stock.error).toBeUndefined();
  });
  it('never throws (a stamp failure must not hide the real outcome)', async () => {
    const { stampRun } = await import('./moph-notify.mjs');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(stampRun({ doc: () => ({ set: async () => { throw new Error('denied'); } }) }, 'stock', 'sent')).resolves.toBeUndefined();
  });
});

describe('needsReminder is silent outside working hours', () => {
  it('00:51 Bangkok on a weekday (real case) → no reminder; 15:00 → reminder', async () => {
    const { needsReminder } = await import('./notify-hosxp-missing.mjs');
    const at = (iso) => Date.parse(iso);
    expect(needsReminder({ txs: [], now: at('2026-11-25T17:51:00Z') }).reason).toBe('off-hours'); // Thu 26 Nov 00:51
    expect(needsReminder({ txs: [], now: at('2026-11-26T08:00:00Z') }).remind).toBe(true); // 15:00
    expect(needsReminder({ txs: [], now: at('2026-11-26T14:00:00Z') }).reason).toBe('off-hours'); // 21:00
    expect(needsReminder({ txs: [], now: at('2026-11-26T09:45:00Z') }).reason).toBe('off-hours'); // 16:45
    expect(needsReminder({ txs: [], now: at('2026-11-26T12:00:00Z') }).reason).toBe('off-hours'); // 19:00
  });
});

describe('office hours (Mon–Fri 08:30–16:30 Bangkok)', () => {
  it('inOfficeHours boundaries', async () => {
    const { inOfficeHours } = await import('./moph-notify.mjs');
    const at = (iso) => Date.parse(iso);
    expect(inOfficeHours(at('2026-11-26T01:30:00Z'))).toBe(true); // Thu 08:30
    expect(inOfficeHours(at('2026-11-26T01:29:00Z'))).toBe(false); // 08:29
    expect(inOfficeHours(at('2026-11-26T09:30:00Z'))).toBe(true); // 16:30
    expect(inOfficeHours(at('2026-11-26T09:31:00Z'))).toBe(false); // 16:31
    expect(inOfficeHours(at('2026-11-28T05:00:00Z'))).toBe(false); // Saturday noon
  });
  it('the failure alert is NOT sent at night (02:00) and IS sent in office hours', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message_code":200}' }));
    vi.stubGlobal('fetch', f); vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-25T19:00:00Z')); // Thu 02:00 Bangkok
    await alertMain({ MOPH_NOTIFY_CLIENT_KEY: 'a', MOPH_NOTIFY_SECRET_KEY: 'b' });
    expect(f).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-11-26T03:00:00Z')); // Thu 10:00 Bangkok
    await alertMain({ MOPH_NOTIFY_CLIENT_KEY: 'a', MOPH_NOTIFY_SECRET_KEY: 'b' });
    expect(f).toHaveBeenCalledTimes(1);
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
  it('a national holiday, a special one in HOLIDAYS and a weekend are no office days', async () => {
    const { inOfficeHours, isDayOff } = await import('./moph-notify.mjs');
    const at = (iso) => Date.parse(iso + 'T10:00:00+07:00');
    expect(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-04', '2027-02-22'].map((d) => inOfficeHours(at(d)))).toEqual([true, false, false, false, true, false]);
    expect(isDayOff(at('2027-07-20'), ['2027-07-20'])).toBe(true); expect(isDayOff(at('2027-07-20'), [])).toBe(false);
  });
  it('monthly report: due once, on the first working day of the month — or the next one while it has not gone out', async () => {
    const { monthlyDue } = await import('./notify-monthly-returns.mjs');
    const d = (iso) => Date.parse(iso + 'T03:00:00Z');
    const sent = (month, over = {}) => ({ result: 'sent', month, ranAt: 0, ...over });
    // New Year 2027: 1 Jan is a Friday and a holiday; this used to send on the 1st, and never on the 4th
    expect(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map((x) => monthlyDue('2026-12', sent('2026-11'), d(x)))).toEqual([false, false, false, true]);
    expect(monthlyDue('2026-12', sent('2026-12'), d('2027-01-05'))).toBe(false);          // gone out
    expect(monthlyDue('2026-12', { result: 'failed', month: '2026-12' }, d('2027-01-05'))).toBe(true); // the 4th failed
    expect(monthlyDue('2026-12', sent('2026-11', { autoMonth: '2026-12' }), d('2027-01-06'))).toBe(false); // another month sent by hand since
    expect(monthlyDue('2026-12', sent('2026-11'), d('2027-01-11'))).toBe(false);          // too late to start
    expect(monthlyDue('2027-04', null, d('2027-05-01'))).toBe(false); expect(monthlyDue('2027-04', null, d('2027-05-03'))).toBe(true); // Sat 1 May → Mon 3
    for (let y = 2026; y <= 2040; y++) for (let m = 1; m <= 12; m++) { // some day in the window always qualifies
      const days = Array.from({ length: 10 }, (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
      expect(days.some((x) => monthlyDue('x', null, d(x)))).toBe(true);
    }
  });
});

describe('alreadySentToday (no double post when GitHub schedule and an external trigger both run)', () => {
  const dbWith = (st) => ({ doc: () => ({ get: async () => ({ data: () => ({ hosxp: st, stock: st }) }) }) });
  const at = (iso) => Date.parse(iso);
  it('true only for a SENT stamp from the same Bangkok day (and same round when given)', async () => {
    const { alreadySentToday } = await import('./moph-notify.mjs');
    const now = at('2026-11-30T05:00:00Z'); // Mon 12:00 Bangkok
    const sent = { result: 'sent', ranAt: at('2026-11-30T01:31:00Z'), round: 1 }; // 08:31 same day
    expect(await alreadySentToday(dbWith(sent), 'stock', { now })).toBe(true);
    expect(await alreadySentToday(dbWith(sent), 'hosxp', { now, round: 1 })).toBe(true);
    expect(await alreadySentToday(dbWith(sent), 'hosxp', { now, round: 2 })).toBe(false);
    expect(await alreadySentToday(dbWith({ ...sent, ranAt: at('2026-11-29T05:00:00Z') }), 'stock', { now })).toBe(false); // yesterday
    expect(await alreadySentToday(dbWith({ ...sent, result: 'nothing' }), 'stock', { now })).toBe(false);
    expect(await alreadySentToday(dbWith({ ...sent, ranAt: at('2026-11-29T17:30:00Z') }), 'stock', { now })).toBe(true); // 00:30 Bangkok today = same Bangkok day
    expect(await alreadySentToday({ doc: () => ({ get: async () => { throw new Error('x'); } }) }, 'stock', { now })).toBe(false);
  });
});

describe('alreadySentToday for the monthly report: only the SAME month counts', () => {
  it('a manual send of another month earlier the same day does not block the scheduled report', async () => {
    const { alreadySentToday } = await import('./moph-notify.mjs');
    const db = (st) => ({ doc: () => ({ get: async () => ({ data: () => ({ monthly: st }) }) }) });
    const now = Date.parse('2026-12-01T02:00:00Z'); // 09:00 Bangkok on the 1st
    const sentEarlier = { result: 'sent', ranAt: Date.parse('2026-12-01T01:00:00Z'), month: '2026-10' }; // someone re-sent October at 08:00
    expect(await alreadySentToday(db(sentEarlier), 'monthly', { now, month: '2026-11' })).toBe(false);
    expect(await alreadySentToday(db({ ...sentEarlier, month: '2026-11' }), 'monthly', { now, month: '2026-11' })).toBe(true);
    expect(await alreadySentToday(db(sentEarlier), 'monthly', { now })).toBe(true); // no month asked → old behaviour
  });
});

describe('HOSxP reminder — an import today that does not reach yesterday', () => {
  const doneToday = [{ type: 'reconcile_hosxp', ts: WED - 3600000 }];
  it('stays silent when the import covers up to yesterday (nothing outstanding)', () => {
    expect(needsReminder({ txs: doneToday, now: WED, missing: { n: 0, first: null, last: null } }).reason).toBe('already-reconciled');
  });
  it('reminds when something was imported today but working days are still uncovered (e.g. a file saved under a wrong date)', () => {
    const r = needsReminder({ txs: doneToday, now: WED, missing: { n: 2, first: '2026-11-23', last: '2026-11-24' } });
    expect(r).toEqual({ remind: true, reason: 'covered-short' });
  });
  it('is unchanged when the caller passes no coverage information (old behaviour)', () => {
    expect(needsReminder({ txs: doneToday, now: WED }).reason).toBe('already-reconciled');
  });
  it('weekend / holiday / off-hours still win over everything', () => {
    expect(needsReminder({ txs: doneToday, now: SAT, missing: { n: 3, first: 'a', last: 'b' } }).remind).toBe(false);
  });
  it('the message says an import happened, which days are uncovered and the last covered day', () => {
    const t = JSON.stringify(reminderMessage(WED, { round: 1, reconciledToday: true, lastCoveredTo: '2026-11-20', missing: { n: 2, first: '2026-11-23', last: '2026-11-24' } }));
    expect(t).toContain('ตัดยอด HOSxP แล้ว แต่ยังไม่ครอบคลุมถึงเมื่อวาน');
    expect(t).toContain('ค้าง 2 วันทำการ');
    expect(t).toContain('20 พ.ย.');
    expect(t).toContain('23 พ.ย. – 24 พ.ย.');
  });
  it('uses the same launch-day constant as the app', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/store/selectors.ts', 'utf8')).toContain("APP_LIVE_FROM_ISO = '" + APP_LIVE_FROM_ISO + "'");
  });
});
