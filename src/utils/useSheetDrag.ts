import { useMemo, useRef, type RefObject, type TouchEvent } from 'react';

/** How far down (px) counts as "close it", and the speed (px/ms) that counts as a flick even when shorter. */
export const CLOSE_PX = 110;
export const FLICK = 0.6;

/** Pull a bottom sheet down by its handle/title to close it, the way sheets work in phone apps. It follows the finger, springs back when let go early,
 *  and closes through the same `onClose` as ✕ — so a form with unsaved edits still gets to ask first (the sheet springs back while it asks). */
export function useSheetDrag(card: RefObject<HTMLElement>, onClose: () => void) {
  const from = useRef<{ y: number; t: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  return useMemo(() => {
    const place = (dy: number, settle: boolean) => {
      const el = card.current;
      if (!el) return;
      // the entry animation holds `transform` until it is replaced, so it has to go before an inline transform can show
      el.style.animation = 'none';
      el.style.transition = settle ? 'transform .28s var(--ease-out)' : 'none';
      el.style.transform = dy > 0 ? 'translateY(' + dy + 'px)' : '';
    };
    return {
      start: (e: TouchEvent) => { from.current = e.touches.length === 1 ? { y: e.touches[0]!.clientY, t: Date.now() } : null; },
      move: (e: TouchEvent) => { if (from.current) place(Math.max(0, e.touches[0]!.clientY - from.current.y), false); },
      end: (e: TouchEvent) => {
        const f = from.current;
        from.current = null;
        if (!f) return;
        const dy = (e.changedTouches[0]?.clientY ?? f.y) - f.y;
        if (dy <= 0) return;
        place(0, true);
        if (dy > CLOSE_PX || (dy > 30 && dy / Math.max(1, Date.now() - f.t) > FLICK)) {
          card.current?.style.setProperty('--drag', dy + 'px'); // the exit animation carries on from where the finger let go
          close.current();
        }
      },
    };
  }, [card]);
}
