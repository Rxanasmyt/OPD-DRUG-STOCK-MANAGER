import { useSyncExternalStore } from 'react';

/** Wide = a landscape tablet or a computer: room for the side menu next to the page. Must match the `min-width: 1024px` block in styles.css. */
export const WIDE_QUERY = '(min-width: 1024px)';
const mql = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY) : null);
const subscribe = (cb: () => void) => {
  const m = mql();
  m?.addEventListener?.('change', cb);
  return () => m?.removeEventListener?.('change', cb);
};
export const useWide = (): boolean => useSyncExternalStore(subscribe, () => mql()?.matches ?? false, () => false);
