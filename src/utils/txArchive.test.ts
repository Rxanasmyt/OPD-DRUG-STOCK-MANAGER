import { describe, it, expect } from 'vitest';
import { archivePeriods, archiveRowOf, decodeRows, encodeRows, stitchArchive, withCurrentNames, type ArchiveDoc, type ArchiveRow } from './txArchive';

const at = (iso: string) => Date.parse(iso + '+07:00');
const row = (id: string, iso: string, o: Partial<ArchiveRow> = {}): ArchiveRow => ({ id, type: 'reconcile_hosxp', name: 'ยา ก', medId: 'm1', qty: -5, ts: at(iso), ...o });
const docOf = (from: string, to: string, rows: ArchiveRow[]): ArchiveDoc => ({ from: at(from), to: at(to), n: rows.length, builtAt: 1, rows: encodeRows(rows) });

describe('archivePeriods', () => {
  it('half-months in Bangkok time, touching end to end, across a year', () => {
    const p = archivePeriods(at('2026-12-15T23:59:59'), at('2027-01-20T10:00:00'));
    expect(p.map((x) => x.id)).toEqual(['2026-12-a', '2026-12-b', '2027-01-a', '2027-01-b']);
    expect(p[0]!.from).toBe(at('2026-12-01T00:00:00')); expect(p[1]!.from).toBe(at('2026-12-16T00:00:00'));
    p.forEach((x, i) => { if (i) expect(x.from).toBe(p[i - 1]!.to); });
    expect(archivePeriods(at('2026-12-16T00:00:00'), at('2026-12-16T00:00:01')).map((x) => x.id)).toEqual(['2026-12-b']);
  });
});

describe('rows', () => {
  it('survive the round trip exactly, absent fields staying absent', () => {
    const rows = [row('a', '2026-12-01T08:00:00', { coveredFrom: '2026-11-30', coveredTo: '2026-11-30', loc: 'floor', reportedQty: 9 }), row('b', '2026-12-02T08:00:00', { qty: 0, reportedQty: 0 }), { id: 'c', type: 'transfer_to_floor', name: '', qty: 12.5, ts: 5, to: 'floor' } as ArchiveRow];
    expect(decodeRows(encodeRows(rows))).toEqual(rows);
  });
  it('keeps what the figures need and nothing about who did it', () => {
    const r = archiveRowOf('x', { type: 'reconcile_hosxp', name: 'ยา ก', medId: 'm1', qty: 0, ts: 5, by: 'คนทำ', unit: 'เม็ด', reason: 'นำเข้าจากไฟล์ HOSxP', note: 'จ่ายจริง 88 เม็ด ตามไฟล์ HOSxP' });
    expect(r).toEqual({ id: 'x', type: 'reconcile_hosxp', name: 'ยา ก', medId: 'm1', qty: 0, ts: 5, reason: 'นำเข้าจากไฟล์ HOSxP', reportedQty: 88 }); // the amount only its note had
    expect(archiveRowOf('y', { type: 'count', name: 'n', qty: 3, ts: 5, note: '#abc123 ยกเลิกโดย ใครบางคน' })!.note).toBe('#abc123');
    expect(archiveRowOf('z', { type: 'count', qty: 'x', ts: 5 })).toBeNull();
  });
});

describe('stitchArchive', () => {
  const nov = docOf('2026-11-16T00:00:00', '2026-12-01T00:00:00', [row('n1', '2026-11-17T08:00:00'), row('n2', '2026-11-30T08:00:00')]);
  const dec = docOf('2026-12-01T00:00:00', '2026-12-10T00:00:00', [row('d1', '2026-12-02T08:00:00')]);
  it('takes what is packed and leaves only the end to read live', () => {
    const s = stitchArchive([dec, nov], at('2026-11-20T00:00:00'));
    expect(s.rows.map((r) => r.id)).toEqual(['n2', 'd1']);
    expect(s.gaps).toEqual([{ from: at('2026-12-10T00:00:00'), to: Infinity }]);
  });
  it('a missing or unreadable document, and a start before the first one, are read live too', () => {
    const s = stitchArchive([nov, { ...dec, rows: '{broken' }], at('2026-11-01T00:00:00'), at('2026-12-20T00:00:00'));
    expect(s.rows.map((r) => r.id)).toEqual(['n1', 'n2']);
    expect(s.gaps).toEqual([{ from: at('2026-11-01T00:00:00'), to: at('2026-11-16T00:00:00') }, { from: at('2026-12-01T00:00:00'), to: at('2026-12-20T00:00:00') }]);
    expect(stitchArchive([], 5)).toEqual({ rows: [], gaps: [{ from: 5, to: Infinity }] });
  });
  it('a range that ends inside the archive needs no live read', () => {
    expect(stitchArchive([nov, dec], at('2026-11-20T00:00:00'), at('2026-12-01T00:00:00'))).toEqual({ rows: [decodeRows(nov.rows)[1]], gaps: [] });
  });
});

it('withCurrentNames: a renamed drug keeps its history; an unknown one keeps the name on the row', () => {
  const rows = [row('a', '2026-12-01T08:00:00'), row('b', '2026-12-01T08:00:00', { medId: 'gone' })];
  expect(withCurrentNames(rows, [{ id: 'm1', name: 'ยา ก ใหม่' }]).map((r) => r.name)).toEqual(['ยา ก ใหม่', 'ยา ก']);
});
