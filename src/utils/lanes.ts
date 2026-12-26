/** Runs `work` for every item, a few at a time: a hundred counts one after another means a hundred round trips of waiting. Only for items that do not touch
 * the same record. An error thrown by `work` stops the rest. */
export async function inLanes<T>(items: readonly T[], work: (item: T, index: number) => Promise<void>, lanes = 5): Promise<void> {
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(lanes, items.length) }, async () => {
    while (!failed && next < items.length) { const i = next++; try { await work(items[i]!, i); } catch (e) { failed = true; throw e; } }
  }));
}
