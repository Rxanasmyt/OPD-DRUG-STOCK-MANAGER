/** Lets the newest of a burst through and drops the rest. Deducting a HOSxP file changes 150 drugs one after the other, and each change used to bring the drug
 * list, the history and the shelf lots back in full, one screen redraw apiece: hundreds of redraws in a few seconds, on a slow phone more work than the
 * deduction itself. The first call goes through at once (a single tap never waits); calls that follow within `gap` ms wait for the end of it, only the last
 * one of each key is kept, and they are run together, so React draws them as one. */
export function latestOnly(gap: number) {
  const waiting = new Map<string, () => void>();
  let last = -Infinity, timer: number | undefined;
  const flush = () => {
    window.clearTimeout(timer); timer = undefined;
    const run = [...waiting.values()];
    waiting.clear();
    run.forEach((f) => f());
    last = performance.now(); // counted from the end of the work: a slow phone gets its breathing space
  };
  return {
    run(key: string, f: () => void) {
      const wait = gap - (performance.now() - last);
      if (timer === undefined && wait <= 0) { f(); last = performance.now(); return; }
      waiting.set(key, f);
      timer ??= window.setTimeout(flush, wait);
    },
    /** what still waits, now */
    flush,
    /** what still waits is dropped */
    stop() { window.clearTimeout(timer); timer = undefined; waiting.clear(); },
  };
}
