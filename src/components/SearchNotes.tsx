import type { Med } from '../types';
import { nf } from '../utils/format';
import { drugSearch } from '../utils/drugSearch';
import { isOnStockHold } from '../store/selectors';

/** Under a drug search box: the hits are only near spellings of what was typed. Look-alike names are a real risk, so this is said every time. */
export function NearSpelling({ show, q }: { show: boolean; q: string }) {
  if (!show) return null;
  return <div className="sn sn--near" role="status" data-testid="near-spelling"><b>ไม่มียาที่สะกดว่า “{q.trim()}”</b> — แสดงชื่อที่ใกล้เคียง ตรวจชื่อและความแรงก่อนเลือก</div>;
}

/** The list is also narrowed by a filter chip: say so instead of leaving "not found", which reads as "this drug is not in the app". */
export function FilterNote({ widened, outside, onShowAll }: { widened: boolean; outside: number; onShowAll: () => void }) {
  if (widened) return <div className="sn" role="status" data-testid="search-widened"><span>ยาที่ค้นหาไม่อยู่ในตัวกรองที่เลือก — <b>แสดงจากยาทั้งหมดให้แล้ว</b></span></div>;
  if (outside > 0) return <div className="sn" role="status"><span>อีก {nf(outside)} ตัวตรงกับคำค้น แต่อยู่นอกตัวกรอง</span><button type="button" onClick={onShowAll}>ดูทั้งหมด</button></div>;
  return null;
}

/** Why a drug that exists is not in this list (switched off / temporarily out of stock) — '' when there is no such drug. */
export function hiddenDrugReason(meds: readonly Med[], q: string): string {
  const s = drugSearch(meds, q);
  if (!s.active || s.fuzzy) return '';
  const m = meds.filter(s.has).sort((a, b) => s.rank(b) - s.rank(a)).find((x) => !x.active || isOnStockHold(x));
  return m ? m.name + (m.active ? ' ทำเครื่องหมาย “ขาดชั่วคราว” อยู่' : ' ปิดใช้งานอยู่ในแอป') : '';
}

/** Notes under a pick-one search box: near spellings, or why nothing came up. */
export function PickerNotes({ meds, q, found }: { meds: readonly Med[]; q: string; found: number }) {
  if (!q.trim()) return null;
  if (found > 0) return <NearSpelling show={isNearOnly(meds, q)} q={q} />;
  return <div className="sn" role="status" data-testid="picker-none">{hiddenDrugReason(meds, q) || 'ไม่พบยาที่ตรงกับ “' + q.trim() + '” — ลองพิมพ์ชื่อสั้นลง'}</div>;
}
/** Enter must never pick a drug whose name is only similar to what was typed. */
export const isNearOnly = (meds: readonly Med[], q: string): boolean => drugSearch(meds.filter((m) => m.active), q).fuzzy;
