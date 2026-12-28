import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { Med } from '../src/types';
import { parseHosxpUsageWorkbook } from '../src/utils/usageImport';
import { matchHosxpMed } from '../src/store/selectors';
import { matchSlipRow, parseSlipLines, slipComplete } from '../src/utils/whSlip';
import { isoDate } from '../src/utils/format';
import { DAY, OOC_NO, REAL_NO, SLIP_NO, fileDays, seed, sheetOf } from './data';

// mornings and nights of ordinary weeks, a Monday, a long new year, Songkran, a leap day, the turn of a budget year
const DAYS = ['2026-12-28T09:00', '2026-12-29T23:59', '2027-01-04T08:00', '2027-01-01T00:01', '2027-04-19T10:00', '2028-02-29T12:00', '2027-10-01T07:00', '2027-05-15T18:00'].map((d) => Date.parse(d + ':00+07:00'));
type R = Record<string, unknown>;
const buf = (rows: (string | number)[][]) => { const b = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(rows), 'Sheet1'); return XLSX.write(b, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer; };

describe('practice data', () => {
  it.each(DAYS)('starts sound on day %d: shelf = its lots, nothing below zero, no movement in the future', (now) => {
    const s = seed(now), meds = s.meds as unknown as Med[];
    for (const m of meds) {
      const shelf = s.floorLots!.filter((l) => l.medId === m.id).reduce((a, l) => a + (l.qty as number), 0), lots = s.lots!.filter((l) => l.medId === m.id);
      expect(shelf, m.name).toBe(m.floor); expect(m.floor, m.name).toBeGreaterThan(0);
      expect(lots.length, m.name).toBeGreaterThan(0); expect(lots.every((l) => (l.qty as number) > 0 && (l.exp as number) > now), m.name).toBe(true);
    }
    expect(s.txs!.every((t) => (t.ts as number) < now && Number.isFinite(t.qty) && t.qty !== 0)).toBe(true);
    expect(s.txs!.filter((t) => t.type === 'reconcile_hosxp').every((t) => (t.qty as number) < 0)).toBe(true);
    // nothing is deducted yet for the days the file covers
    const first = isoDate(now - fileDays(now) * DAY); expect(s.txs!.every((t) => String(t.coveredTo ?? '') < first)).toBe(true);
    expect(meds.filter((m) => m.floor < (m.floorMin ?? 0)).length).toBeGreaterThanOrEqual(4); // something to refill right away
  });

  it.each(DAYS)('the HOSxP file of day %d is read like a real one, and asks about one drug', async (now) => {
    const f = sheetOf('hosxp', now), r = await parseHosxpUsageWorkbook(buf(f.rows)), meds = seed(now).meds as unknown as Med[];
    expect(r.skipped).toBe(0); expect(r.missingNos).toEqual([]);
    expect(r.dateRange).toEqual({ from: isoDate(now - fileDays(now) * DAY), to: isoDate(now - DAY) });
    const open = r.rows.filter((x) => matchHosxpMed(meds, x.name).kind !== 'exact').map((x) => x.name);
    expect(open).toHaveLength(2); expect(open[0]).toMatch(/dry syrup/); expect(open[1]).toMatch(/ไม่มีในแอป/);
  });

  it.each(DAYS)('the slips of day %d are complete and every line finds its drug', (now) => {
    const meds = seed(now).meds as unknown as Med[], read = (k: 'slip' | 'ooc' | 'real') => parseSlipLines(sheetOf(k, now).rows);
    const slip = read('slip'), ooc = read('ooc'), real = read('real');
    expect([slip.recvNo, ooc.recvNo, real.recvNo]).toEqual([SLIP_NO, OOC_NO, REAL_NO]);
    expect([!!slip.advance, !!ooc.advance, !!real.advance]).toEqual([false, true, false]);
    for (const d of [slip, ooc, real]) { expect(slipComplete(d)).toBe(true); for (const r of d.rows) expect(matchSlipRow(r, meds).state, r.name).toBe('ok'); }
    expect([slip.date, slip.rows.every((r) => r.lot && r.exp > isoDate(now))]).toEqual([isoDate(now), true]);
    expect(real.rows.map((r) => [r.code, r.packs * r.pack])).toEqual(ooc.rows.map((r) => [r.code, r.packs * r.pack])); // the same goods, now with their own slip
  });

  it('holds invented people and numbers only', () => {
    const text = JSON.stringify(seed(DAYS[0]!));
    for (const u of seed(DAYS[0]!).users!) expect((u as R).name).toMatch(/ตัวอย่าง/);
    expect(text).not.toMatch(/@/); expect(seed(DAYS[0]!).returns!.every((r) => /^99000\d\d$/.test(String(r.hn)))).toBe(true);
  });
});
