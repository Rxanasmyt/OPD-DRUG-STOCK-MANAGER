import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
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
    expect(seen).toEqual([10, 19, 39, 59, 75]); // a few to follow the first screenful, then by the step
    rerender(<List n={75} k="b" />); // another filter: from the top again
    expect(screen.getAllByText('row')).toHaveLength(10);
  });
  it('without the browser feature the whole list is there', () => {
    g.IntersectionObserver = undefined;
    render(<List n={75} k="a" />);
    expect(screen.getAllByText('row')).toHaveLength(75);
  });
  it('a list left scrolled down comes back with as many rows, so the place in it is still there; one left at the top starts small again', () => {
    let near: () => void = () => {};
    g.IntersectionObserver = vi.fn((cb: (e: { isIntersecting: boolean }[]) => void) => { near = () => cb([{ isIntersecting: true }]); return { observe() {}, disconnect() {} }; });
    const Screen = () => { const list = useRef<HTMLDivElement>(null); const [shown, more] = useGrowing(75, 'place', 10, 20, list); return <div ref={list}>{Array.from({ length: shown }, (_, i) => <p key={i}>row</p>)}{more}</div>; };
    const App = ({ open }: { open: boolean }) => <main style={{ overflowY: 'auto' }}>{open && <Screen />}</main>;
    const { rerender, container } = render(<App open />);
    const main = container.querySelector('main')!;
    act(() => near()); act(() => near());
    expect(screen.getAllByText('row')).toHaveLength(39);
    main.scrollTop = 900; rerender(<App open={false} />); rerender(<App open />);
    expect(screen.getAllByText('row')).toHaveLength(39);
    main.scrollTop = 0; rerender(<App open={false} />); rerender(<App open />);
    expect(screen.getAllByText('row')).toHaveLength(10);
  });
});
