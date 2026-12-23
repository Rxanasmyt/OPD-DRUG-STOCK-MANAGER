import { flushSync } from 'react-dom';

type VtDocument = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> } };

/** Switches light/dark with the new theme spreading out in a circle from the button that was pressed (View Transitions API). Where the browser
 *  has no such API, or the person asked for reduced motion, the theme just switches as before. The switch itself never waits on the effect. */
export function revealTheme(from: HTMLElement, toggle: () => void): void {
  const doc = document as VtDocument;
  if (!doc.startViewTransition || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { toggle(); return; }
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const root = document.documentElement;
  root.style.setProperty('--vt-x', x + 'px');
  root.style.setProperty('--vt-y', y + 'px');
  root.style.setProperty('--vt-r', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px');
  root.dataset.vt = 'theme';
  const done = () => { delete root.dataset.vt; };
  let toggled = false;
  const run = () => { toggled = true; flushSync(toggle); };
  try {
    const t = doc.startViewTransition(run);
    t.ready.catch(() => { /* skipped (tab hidden, another transition) — the theme has still changed */ });
    t.finished.then(done, done);
  } catch {
    done();
    if (!toggled) toggle();
  }
}
