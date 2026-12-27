import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ShortfallList } from './ReconcileFlow';
import type { ReconcileResult } from '../types';

const e = (medId: string, reported: number, deducted: number) => ({ medId, name: 'ยา ' + medId, txId: 't' + medId, reported, deducted, unit: 'เม็ด' });
const result = { at: 1000, from: '', to: '', fileName: null, applied: 4, alreadyDone: 0, zeroQty: 0, skipped: [], clamped: [], undone: false, entries: [e('a', 100, 90), e('b', 50, 0), e('ok', 20, 20), e('c', 30, 10)] } as ReconcileResult;

describe('drugs that ran short after a HOSxP deduction', () => {
  it('lists only the short ones, worst first, each with its own count button', () => {
    const count = vi.fn(); const print = vi.fn();
    render(<ShortfallList result={result} countedAt={() => 0} onCount={count} onPrint={print} />);
    const names = within(screen.getByTestId('shortfall-list')).getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter(Boolean);
    expect(names).toEqual(['นับ ยา b', 'นับ ยา c', 'นับ ยา a']);
    fireEvent.click(screen.getByRole('button', { name: 'นับ ยา c' }));
    expect(count).toHaveBeenCalledWith('c', ['b', 'c', 'a']);
    fireEvent.click(screen.getByRole('button', { name: /พิมพ์ใบเดินนับ 3 ตัว/ }));
    expect(print).toHaveBeenCalledWith(['b', 'c', 'a']);
  });
  it('a drug counted after the deduction is ticked off and left out of the sheet', () => {
    const print = vi.fn();
    render(<ShortfallList result={result} countedAt={(id) => (id === 'b' ? 2000 : 500)} onCount={() => {}} onPrint={print} />);
    expect(screen.queryByRole('button', { name: 'นับ ยา b' })).toBeNull();
    expect(screen.getByText('นับแล้ว')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /พิมพ์ใบเดินนับ 2 ตัว/ }));
    expect(print).toHaveBeenCalledWith(['c', 'a']);
  });
  it('offers one walk over what is left, worst first, each drug once', () => {
    const walk = vi.fn();
    const twice = { ...result, entries: [...result.entries, e('b', 8, 0)] } as ReconcileResult;
    const { rerender } = render(<ShortfallList result={twice} countedAt={(id) => (id === 'c' ? 2000 : 0)} onCount={() => {}} onPrint={() => {}} onWalk={walk} />);
    expect(screen.getByTestId('short-walk')).toHaveTextContent('เดินนับทีละชั้น 2 ตัว');
    fireEvent.click(screen.getByTestId('short-walk'));
    expect(walk).toHaveBeenCalledWith(['b', 'a']);
    rerender(<ShortfallList result={{ ...result, entries: Array.from({ length: 14 }, (_, i) => e('m' + i, 50, 0)) } as ReconcileResult} countedAt={() => 0} onCount={() => {}} onPrint={() => {}} onWalk={walk} />);
    expect(screen.getByTestId('short-walk')).toHaveTextContent('10 ตัวแรก');
    rerender(<ShortfallList result={result} countedAt={() => 2000} onCount={() => {}} onPrint={() => {}} onWalk={walk} />);
    expect(screen.queryByTestId('short-walk')).toBeNull();
  });
});
