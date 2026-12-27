import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

const scroller = (el: HTMLElement): HTMLElement | null => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };

/** Lists left scrolled down → how many rows were drawn, so that coming back finds the same place: the list used to start over with its first rows, and a place
 * further down than those reach was lost. Not more than a list can be drawn with in one go on a slow phone. */
const LEFT = new Map<string, number>();
const LEFT_MAX = 120;

/** Draws a long list a screenful at a time: the first rows at once, more whenever the end comes near. Every row can be reached by scrolling — a fixed cap used
 * to end the list after 60 or 150 drugs — and opening a list costs the same for 20 drugs as for 400. `key`: whatever makes it another list (filter, order,
 * search); it starts from the top again then, and `list` is
 * brought back to its first row if it had been scrolled past. `first` is what fills the screen: the tap that opens the list waits for those rows
 * only, the next few follow right after. Place the returned element right after the last row. */
export function useGrowing(total: number, key: string, first = 14, step = 24, list?: RefObject<HTMLElement>): [number, ReactNode] {
  const [grown, setGrown] = useState(() => ({ key, n: LEFT.get(key) ?? first }));
  const n = grown.key === key ? grown.n : first;
  const end = useRef<HTMLDivElement>(null);
  const was = useRef(key);
  useEffect(() => {
    if (was.current === key) return; was.current = key;
    const el = list?.current, box = el && scroller(el); if (!el || !box) return;
    const past = el.getBoundingClientRect().top - box.getBoundingClientRect().top - 150; // 150: the search bar pinned above the list
    if (past < -40) box.scrollTop += past; // not scrollBy: Safari before 14 has none, and the screen would crash
  }, [key, list]);
  const at = useRef({ key, n }); at.current = { key, n };
  useLayoutEffect(() => {
    const el = list?.current;
    return () => {
      const box = el && scroller(el), { key: k, n: rows } = at.current;
      if (LEFT.size > 20) LEFT.clear();
      if (box && box.scrollTop > 200 && rows > first) LEFT.set(k, Math.min(rows, LEFT_MAX)); else LEFT.delete(k);
    };
  }, [list, first]);
  const can = typeof IntersectionObserver === 'function'; // without it (very old browsers, tests) the whole list is simply drawn
  const shown = can ? Math.min(n, total) : total;
  useEffect(() => {
    const el = end.current; if (!el || shown >= total) return;
    // a new observer each time: one that already sees the end does not report it again after the next rows are in
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setGrown({ key, n: n + (n < 14 ? 9 : step) }); }, { root: scroller(el), rootMargin: '1400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, total, key, n, step]);
  return [shown, shown < total ? <div ref={end} className="grow-end" aria-hidden="true" /> : null];
}
