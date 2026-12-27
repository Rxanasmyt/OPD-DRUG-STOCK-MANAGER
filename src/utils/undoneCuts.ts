/** Only what is needed of a ledger row, so that the nightly script can use the very same rule on raw documents. */
export interface CutRow { id?: string; type: string; medId?: string | null; name: string; qty: number; reportedQty?: number; ts: number; coveredFrom?: string; coveredTo?: string }

const amount = (t: CutRow) => t.reportedQty ?? -t.qty;
export const isCutReversal = (t: CutRow) => t.type === 'reconcile_hosxp' && (t.reportedQty ?? 0) < 0;
const key = (t: CutRow) => (t.medId ?? t.name) + '|' + (t.coveredFrom ?? '') + '|' + (t.coveredTo ?? '');

/** The deduction rows that "ย้อนการตัดยอด HOSxP" took back. Undoing deletes nothing: it adds a row with the id of the original + 'u' (older ones carry no link and
 * belong to the newest row before them of the same drug, days and amount). Looking only at whether a drug's total for those days was back to nothing kept the undone
 * row as well once the right file had been attached, and every report that adds up lines counted that day twice. */
export function undoneCuts<T extends CutRow>(rows: readonly T[]): Set<T> {
  const out = new Set<T>(), back = rows.filter(isCutReversal);
  if (!back.length) return out;
  const cuts = rows.filter((t) => t.type === 'reconcile_hosxp' && !isCutReversal(t)), byId = new Map(cuts.map((t) => [t.id, t])), loose: T[] = [];
  for (const u of back) { const own = u.id?.endsWith('u') ? byId.get(u.id.slice(0, -1)) : undefined; if (own) out.add(own); else loose.push(u); }
  for (const u of loose) {
    const own = cuts.filter((t) => !out.has(t) && key(t) === key(u) && amount(t) === -u.reportedQty! && t.ts <= u.ts).sort((a, b) => b.ts - a.ts)[0];
    if (own) out.add(own);
  }
  // whatever could not be paired (the amounts differ): the days are not deducted at all when nothing is left of them
  const net = new Map<string, number>(), reversed = new Set(back.map(key));
  for (const t of [...cuts, ...back]) net.set(key(t), (net.get(key(t)) ?? 0) + amount(t));
  for (const t of cuts) if (reversed.has(key(t)) && net.get(key(t))! <= 0) out.add(t);
  return out;
}
