import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useGrowing } from './useGrowing';

const List = ({ n, k }: { n: number; k: string }) => { const [shown, more] = useGrowing(n, k, 10, 20); return <div>{Array.from({ length: shown }, (_, i) => <p key={i}>row</p>)}{more}</div>; };
const g = globalThis as { IntersectionObserver?: unknown }, real = g.IntersectionObserver;
afterEach(() => { g.IntersectionObserver = real; });
describe('useGrowing', () => {
  it('draws the first rows, then more each time the end comes near, down to the very last one', () => {
    let near: () => void = () => {};
    g.IntersectionObserver = vi.fn((cb: (e: { isIntersecting: boolean }[]) => void) => { near = () => cb([{ isIntersecting: true }]); return { observe() {}, disconnect() {} }; });
    const { rerender } = render(<List n={75} k="a" />);
    const seen = [screen.getAllByText('row').length];
    for (let i = 0; i < 4; i++) { act(() => near()); seen.push(screen.getAllByText('row').length); }
    expect(seen).toEqual([10, 30, 50, 70, 75]);
    rerender(<List n={75} k="b" />); // another filter: from the top again
    expect(screen.getAllByText('row')).toHaveLength(10);
  });
  it('without the browser feature the whole list is there', () => {
    g.IntersectionObserver = undefined;
    render(<List n={75} k="a" />);
    expect(screen.getAllByText('row')).toHaveLength(75);
  });
});
