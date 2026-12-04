import { useEffect, useRef, type RefObject } from 'react';

/** Multi-item entry screens (receive a delivery, add several returns): when the picked drug is cleared again (added to the list / sheet closed)
 * put the cursor back in the screen's search box so the next drug can be typed at once — it used to need an extra tap on the field every time.
 * Fires only on the set → cleared transition (never on first load, so opening a screen doesn't pop the keyboard) and only when nothing else
 * holds the focus (the sheet's own button has just unmounted, so focus fell back to <body>), so it never steals the cursor from a field the
 * user is already typing in. */
export function useRefocusSearch(rowRef: RefObject<HTMLElement>, picked: boolean): void {
  const had = useRef(false);
  useEffect(() => {
    if (had.current && !picked) {
      const input = rowRef.current?.querySelector('input');
      const a = document.activeElement;
      if (input && (!a || a === document.body || a === input)) input.focus();
    }
    had.current = picked;
  }, [picked, rowRef]);
}
