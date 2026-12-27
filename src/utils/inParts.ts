/** Cuts a list into parts of about `size`, in its own order, never dividing what belongs together (`key`): the lots of one drug travel in one commit, so two commits
 * never write the same document. A single group larger than `size` is a part of its own. */
export function inParts<T>(list: readonly T[], key: (x: T) => string, size: number): T[][] {
  const groups = new Map<string, T[]>();
  for (const x of list) { const g = groups.get(key(x)); if (g) g.push(x); else groups.set(key(x), [x]); }
  const parts: T[][] = [];
  for (const g of groups.values()) {
    const last = parts[parts.length - 1];
    if (last && last.length + g.length <= size) last.push(...g); else parts.push([...g]);
  }
  return parts;
}
