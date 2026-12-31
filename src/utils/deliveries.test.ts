import { describe, expect, it } from 'vitest';
import type { Med } from '../types';
import type { ArchiveRow } from './txArchive';
import { compareLines, countsFrom, deliveredByMed, lineState } from './deliveries';
import { editedReason } from './receiptEdit';
import { loanText } from './loans';
import { RETURN_LOAN, RETURN_LOAN_REASON, cameNote } from './returnReasons';

const NOW = Date.parse('2026-12-28T10:00:00+07:00'), DAY = 86400000;
const meds = [{ id: 'a', name: 'ยา a', unit: 'เม็ด', price: 1 }, { id: 'b', name: 'ยา b', unit: 'เม็ด', price: 1 }] as unknown as Med[];
const got = (id: string, medId: string, qty: number, ts: number, o = {}): ArchiveRow => ({ id, type: 'receive_from_central', name: medId, medId, qty, ts, to: 'substock', ...o });
const undo = (id: string, medId: string, qty: number, ts: number): ArchiveRow => ({ id: id + 'x', type: 'count', name: medId, medId, qty: -qty, ts, loc: 'substock', reason: '↩ ยกเลิกรายการคืน · รับเข้า', note: '#' + id + ' · ยกเลิกรับเข้า' });
const sums = (rows: ArchiveRow[], since: (id: string) => number | undefined) => Object.fromEntries([...deliveredByMed(rows, meds, since, NOW)].map(([k, d]) => [k, d.sum]));

describe('what has come of a requisition', () => {
  it('starts at the sheet, or half an hour before the first receipt noted on it', () => {
    expect(countsFrom({ printedAt: 5 })).toBe(5); expect(countsFrom({ printedAt: NOW - DAY, firstReceivedAt: NOW })).toBe(NOW - 1800000); expect(countsFrom({ printedAt: NOW, firstReceivedAt: NOW + 60000 })).toBe(NOW);
  });
  it('adds up the receipts that stand: not earlier ones, not cancelled ones, not loans; what a count had taken in already does count', () => {
    const rows = [got('0', 'a', 70, NOW - 5 * DAY), got('1', 'a', 100, NOW - 2 * DAY), got('2', 'a', 40, NOW - DAY), undo('2', 'a', 40, NOW - DAY + 5), got('3', 'a', 30, NOW - 60000), got('4', 'a', 500, NOW - 50000, { reason: loanText('รพ.สมมติ') }),
      got('5', 'b', 0, NOW - 40000, { reportedQty: 60, reason: 'นับรวมไว้แล้ว' })];
    expect(sums(rows, () => NOW - 3 * DAY).a).toBe(130); expect(deliveredByMed(rows, meds, () => NOW - 3 * DAY, NOW).get('a')!.lines.map((l) => l.id)).toEqual(['3', '1']);
    expect(sums(rows, (id) => (id === 'b' ? NOW - DAY : undefined))).toEqual({ b: 60 });
  });
  it('a corrected receipt counts once, with its new number, on the day the goods came', () => {
    const came = NOW - 2 * DAY, rows = [got('1', 'a', 1000, came), undo('1', 'a', 1000, NOW - 9000), got('1e', 'a', 100, NOW - 8999, { reason: editedReason(came) })];
    expect(sums(rows, () => NOW - 3 * DAY)).toEqual({ a: 100 }); expect(sums(rows, () => NOW - DAY)).toEqual({});
  });
  it('nothing, some of it, all of it', () => { expect([[5, 0], [5, 2], [5, 5], [5, 9]].map(([qty, received]) => lineState({ qty: qty!, received: received! }))).toEqual(['none', 'part', 'full', 'full']); });
  it('numbers started afresh after goods had come are not wrong; a receipt that never reached the requisition is', () => {
    const line = (id: string, medId: string, qty: number, ts: number) => ({ id, medId, qty, ts }), d = (...l: ReturnType<typeof line>[]) => ({ lines: l, sum: l.reduce((n, x) => n + x.qty, 0) });
    const got = new Map([['a', d(line('1', 'a', 60, 10), line('2', 'a', 30, 50))], ['b', d(line('3', 'b', 40, 12))], ['c', d(line('4', 'c', 5, 60))], ['e', d(line('5', 'e', 7, 11), line('6', 'e', 8, 70))]]) as never;
    const say = (e: number) => Object.fromEntries(compareLines([{ medId: 'a', received: 30 }, { medId: 'b', received: 0 }, { medId: 'c', received: 5 }, { medId: 'e', received: e }, { medId: 'f', received: 0 }], got));
    expect(say(8)).toMatchObject({ a: { before: 60, from: 13, off: null }, b: { before: 40, off: null }, c: { before: 0, off: null }, e: { before: 7, off: null }, f: { before: 0, off: null } });
    expect(say(15).e).toMatchObject({ before: 0, off: null }); expect(say(15).b).toMatchObject({ before: 40, off: null }); // one drug counted in by hand does not make the others wrong
    expect(say(7)).toMatchObject({ e: { off: 15 }, a: { before: 60, off: null } });
  });
  it('goods handed back to the warehouse are still to come, a loan handed back changes nothing', () => {
    const came = NOW - DAY, back = (id: string, note: string): ArchiveRow => ({ id, type: 'count', name: 'a', medId: 'a', qty: -40, ts: NOW - 5, loc: 'substock', reason: RETURN_LOAN_REASON, note: RETURN_LOAN + ' · ' + note });
    const rows = [got('1', 'a', 100, came), back('2', 'OOC-1' + cameNote(came)), back('3', 'รพ.สมมติ')];
    expect(sums(rows, () => came)).toEqual({ a: 60 }); expect(sums([...rows, back('4', 'OOC-0' + cameNote(came - DAY))], () => came)).toEqual({ a: 60 }); // that one belonged to the round before
  });
});
