// Count tx notes and the absolute number counted.
/** Every count tx note ends with " · ยอดที่นับ <n> <unit>" — the absolute number counted, which the delta (tx.qty) alone cannot give
 * back. It is what lets "ลงผิดที่ → ย้ายไป…" re-enter the same count on the other store. */
export const COUNTED_TAG = ' · ยอดที่นับ ';
export function countedFromNote(note: string | undefined): number | null {
  const i = (note ?? '').lastIndexOf('ยอดที่นับ');
  if (i < 0) return null;
  const m = /^ยอดที่นับ\s+([\d,]+)/.exec((note ?? '').slice(i));
  return m ? Number(m[1]!.replace(/,/g, '')) : null;
}
