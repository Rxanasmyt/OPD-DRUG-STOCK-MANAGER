// Two devices, two HOSxP files that share a day but not all of them, pressed at the same moment: neither finds the other when it looks, and their rows have
// different ids. The one that finishes last says so. And: a file undone a moment ago is not "already deducted" because the screen is behind the server.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DELTA_NOTE, racedFiles, reconcileCoverage } from './selectors';
import { ReconcileResultCard } from '../screens/ReconcileFlow';
import type { ReconcileResult, Tx } from '../types';

const row = (id: string, medId: string, from: string, to: string, qty: number, more: Partial<Tx> = {}): Tx =>
  ({ id, type: 'reconcile_hosxp', name: medId, medId, qty, unit: 'เม็ด', reason: 'นำเข้าจากไฟล์ HOSxP', note: 'จ่ายจริง', by: 'ก', ts: 1000, coveredFrom: from, coveredTo: to, ...more }) as unknown as Tx;
const mine = new Set(['A', 'B']);

describe('racedFiles', () => {
  const own = [row('o1', 'A', '2026-12-07', '2026-12-08', -5), row('o2', 'B', '2026-12-07', '2026-12-08', -9)];
  const theirs = [row('t1', 'A', '2026-12-07', '2026-12-07', -2), row('t2', 'B', '2026-12-07', '2026-12-07', 0, { reportedQty: 4 })];
  it('names the file that came in while this one was deducted, the drugs it also took (whatever the shelf held), never the own rows', () => {
    expect(racedFiles([...own, ...theirs], new Set(), '2026-12-07', '2026-12-08', mine)).toEqual({ files: [{ from: '2026-12-07', to: '2026-12-07' }], drugs: 2 });
    expect(racedFiles(own, new Set(), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
  });
  it('says nothing of rows that were there when the deduction looked: those were taken into account', () => {
    expect(racedFiles([...own, ...theirs], new Set(['t1', 't2']), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
  });
  it('nor of drugs only the other file has, of days that do not touch, or of a file undone meanwhile', () => {
    expect(racedFiles([row('x', 'C', '2026-12-07', '2026-12-07', -2)], new Set(), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
    expect(racedFiles([row('x', 'A', '2026-12-09', '2026-12-10', -2)], new Set(), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
    expect(racedFiles([theirs[0]!, row('t1u', 'A', '2026-12-07', '2026-12-07', 2, { reportedQty: -2 })], new Set(), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
  });
  it('nor of a line that took only the difference: that device did see this file', () => {
    expect(racedFiles([row('x', 'A', '2026-12-07', '2026-12-09', -3, { note: 'จ่ายจริง 3 เม็ด ตามไฟล์ HOSxP (' + DELTA_NOTE + ' 5)' })], new Set(), '2026-12-07', '2026-12-08', mine).files).toEqual([]);
  });
});

it('an undone file covers nothing once its reversal is among the rows, even when the screen still holds only the deduction', () => {
  const took = row('h1', 'A', '2026-12-07', '2026-12-08', -5), back = row('h1u', 'A', '2026-12-07', '2026-12-08', 5, { reportedQty: -5 });
  expect(reconcileCoverage([took], '2026-12-07', '2026-12-08').byMed.get('A')).toBe(5); // the screen, a few seconds behind
  expect(reconcileCoverage([took, back], '2026-12-07', '2026-12-08').byMed.size).toBe(0); // joined with the server's rows
});

describe('the result card', () => {
  const res = { at: 1, from: '2026-12-07', to: '2026-12-08', fileName: 'h.xlsx', applied: 2, alreadyDone: 0, zeroQty: 0, skipped: [], clamped: [], undone: false,
    entries: [{ medId: 'A', name: 'A', txId: 'h1', deducted: 5, reported: 5, unit: 'เม็ด' }], raced: { files: [{ from: '2026-12-07', to: '2026-12-07' }], drugs: 2 } } as ReconcileResult;
  const card = (raced: boolean, more: Partial<ReconcileResult> = {}) => render(<ReconcileResultCard raced={raced} result={{ ...res, ...more }} onUndo={() => {}} onDismiss={() => {}} busy={false} />);
  it('says which days were taken twice and that one device gives its file back', () => {
    card(true);
    expect(screen.getByTestId('raced').textContent).toMatch(/หักซ้ำ 2 ตัว.*7 ธ\.ค\. 2569.*ย้อนเครื่องเดียวพอ/);
  });
  it('stops saying so once the other device did, or this one', () => {
    card(false); expect(screen.queryByTestId('raced')).toBeNull();
    card(true, { undone: true }); expect(screen.queryByTestId('raced')).toBeNull();
  });
});
