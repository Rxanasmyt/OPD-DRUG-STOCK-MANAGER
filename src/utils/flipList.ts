import { flushSync } from 'react-dom';

/** Re-orders or filters a list with every row sliding from where it was to where it now belongs (FLIP), so "เรียงตามชั้นวาง" is seen as the same
 *  drugs changing places, not as a new page. Rows carry `data-flip={id}`. Only rows that end up on screen move; the change itself is applied at once
 *  and never waits on the effect. Without the Web Animations API, or with reduced motion, it is just the change. */
export function flipList(container: HTMLElement | null, update: () => void): void {
  if (!container || typeof Element.prototype.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { update(); return; }
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-flip]')];
  const before = new Map(rows().map((el) => [el.dataset.flip!, el.getBoundingClientRect()]));
  flushSync(update);
  const vh = window.innerHeight;
  // read every position first, then animate: mixing the two would force one layout per row
  const moves = rows().map((el) => ({ el, now: el.getBoundingClientRect(), old: before.get(el.dataset.flip!) })).filter(({ now }) => now.bottom > 0 && now.top < vh);
  moves.forEach(({ el, now, old }, i) => {
    const near = !!old && Math.abs(old.top - now.top) < vh;
    const dx = near ? old.left - now.left : 0;
    const dy = near ? old.top - now.top : 26;
    if (near && !dx && !dy) return;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)`, opacity: near ? 1 : 0 }, { transform: 'none', opacity: 1 }],
      { duration: 380, delay: near ? 0 : Math.min(i, 8) * 28, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' },
    );
  });
}
