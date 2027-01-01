// ใบเติมหน้างาน as data: the same lines, in the same order and under the same numbers, on paper (print.ts) and on the page "ลงตามใบ" (RefillSheetScreen.tsx).
// Owner's report, Jan 2027: the sheet is carried to the substock, and then every drug has to be looked up again in the app to enter what was really picked.
import { ROUTES, routeGroupLabel, type RouteType } from '../data/routes';
import { LATE_REFILL_REASON } from '../store/selectors';
import type { Tx } from '../types';
import { binCompare } from './binRange';
import { cancelledMoveIds } from './moveUndo';
import { isReversalReason } from './returnReasons';

export const HELD_GROUP = 'ยาขาดชั่วคราว — substock ยังมีให้เติม';
/** "💊 ยากิน" → "ยากิน": a form carries no pictures. */
const plain = (s: string) => s.replace(/^[^A-Za-zก-๙]+/, '');
export const groupLabel = (g: string): string => (g === 'held' ? HELD_GROUP : g === 'extra' ? 'หยิบเพิ่มนอกใบ' : plain(routeGroupLabel(g as RouteType)));

interface Row { name: string; bin: string; from: string; route: RouteType; held?: boolean }
export const byShelf = (a: Row, b: Row): number => binCompare(a.bin, b.bin) || a.name.localeCompare(b.name, 'th');
/** The lines to pick, as they are numbered: by route, then along the SUBSTOCK shelves, because that is the walk the sheet is carried on (owner's question, Dec 2026). */
export function pickGroups<T extends Row>(rows: readonly T[]): { key: string; rows: T[] }[] {
  const byPick = (a: T, b: T) => binCompare(a.from, b.from) || byShelf(a, b);
  return [...ROUTES.map((g) => ({ key: g.id as string, rows: rows.filter((r) => !r.held && r.route === g.id).sort(byPick) })), { key: 'held', rows: rows.filter((r) => r.held).sort(byPick) }].filter((g) => g.rows.length > 0);
}

/** One numbered line: `q` to pick, `h` on the shelf, `f` in the substock, `s` still missing afterwards, `g` its group. */
export interface SheetLine { id: string; q: number; h: number; f: number; mn: number; mx: number; s?: number; g: string }
export interface SheetNote { id: string; h: number; mn: number }
/** `own`: made on the page from the balances of that moment, never printed. `gap`: "เติมก่อนหยุด", every shelf under 85 % of Max. */
export interface RefillSheet { at: number; by: string; cart?: boolean; own?: boolean; gap?: boolean; lines: SheetLine[]; /** substock empty */ none: SheetNote[]; /** comes straight from the warehouse */ direct: SheetNote[]; /** marked as short, nothing left */ held: string[] }

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const notes = (v: unknown): SheetNote[] => (Array.isArray(v) ? (v as SheetNote[]).filter((x) => typeof x?.id === 'string').map((x) => ({ id: x.id, h: num(x.h), mn: num(x.mn) })) : []);
/** What was stored, read with care: one bad sheet must not take the page down. */
export function readSheets(v: unknown): RefillSheet[] {
  if (!Array.isArray(v)) return [];
  return (v as RefillSheet[]).filter((s) => s && num(s.at) > 0 && Array.isArray(s.lines)).map((s) => ({
    at: s.at, by: typeof s.by === 'string' ? s.by : '', ...(s.cart ? { cart: true } : {}), ...(s.own ? { own: true } : {}), ...(s.gap ? { gap: true } : {}),
    lines: s.lines.filter((l) => typeof l?.id === 'string' && num(l.q) > 0).map((l) => ({ id: l.id, q: l.q, h: num(l.h), f: num(l.f), mn: num(l.mn), mx: num(l.mx), ...(num(l.s) > 0 ? { s: l.s! } : {}), g: String(l.g ?? '') })),
    none: notes(s.none), direct: notes(s.direct), held: Array.isArray(s.held) ? s.held.filter((x) => typeof x === 'string') : [],
  })).sort((a, b) => b.at - a.at);
}
/** Kept: the last four, none older than two days — a sheet is of the morning it was printed. */
export const keepSheets = (all: readonly RefillSheet[], now: number): RefillSheet[] =>
  [...new Map(all.map((s) => [s.at, s])).values()].filter((s) => now - s.at < 2 * 86400000).sort((a, b) => b.at - a.at).slice(0, 4);

/** What one person has written in a sheet and not saved yet, kept on the device. `again`: done already, and more is going up. `extra`: picked although the sheet does not name it.
 * `sheet`: the sheet itself, which the team's list drops after four newer ones. */
export interface Written { qty: Record<string, number>; full: string[]; again?: string[]; extra?: SheetLine[]; sheet?: RefillSheet }

/** How the page lines the sheet up: along the substock shelves while picking (as printed), or along the dispensing shelves while filling or checking them. */
export type SheetOrder = 'sub' | 'shelf';
const ORDER_KEY = 'opd-sheet-order';
export const readOrder = (): SheetOrder => { try { return localStorage.getItem(ORDER_KEY) === 'shelf' ? 'shelf' : 'sub'; } catch { return 'sub'; } };
export const writeOrder = (o: SheetOrder): void => { try { localStorage.setItem(ORDER_KEY, o); } catch { /* storage blocked: good for this visit */ } };
/** One walk along the dispensing shelves. What is marked as short, and what the sheet does not name, stay at the foot. */
export const alongShelves = <T extends { l: SheetLine; n: number }>(lines: readonly T[], bin: (x: T) => string): T[] => {
  const foot = (x: T) => (x.l.g === 'extra' ? 2 : x.l.g === 'held' ? 1 : 0);
  return [...lines].sort((a, b) => foot(a) - foot(b) || binCompare(bin(a), bin(b)) || a.n - b.n);
};

/** The ids of the rows a sheet books: the same on every device, so that two people saving one line at the same moment book it once. `gen`: how many rows this
 * sheet has booked for the drug before, so that a second pick, or one entered again after a cancellation, is a row of its own. */
export const sheetKey = (at: number, gen = 0): string => 'rs' + at.toString(36) + 'g' + gen;
/** What is on the shelf already for this sheet: refilled since it was made, on any device and from any page, and not cancelled. */
export function refilledSince(txs: readonly Tx[], at: number): { done: Map<string, number>; rows: Map<string, Tx[]>; gen: Map<string, number> } {
  const off = cancelledMoveIds(txs as Tx[], isReversalReason), done = new Map<string, number>(), rows = new Map<string, Tx[]>(), gen = new Map<string, number>(), own = sheetKey(at).slice(0, -1);
  for (const t of txs) {
    if (t.type !== 'transfer_to_floor' || !t.medId || !(t.qty > 0) || isReversalReason(t.reason)) continue;
    const mine = t.id.startsWith(own); // whatever the clock of the device that saved it says
    if (!mine && (t.ts < at || t.reason === LATE_REFILL_REASON)) continue; // booked while a HOSxP file was deducted: goods of an earlier day, not those of this sheet
    if (mine) gen.set(t.medId, (gen.get(t.medId) ?? 0) + 1);
    if (!off.has(t.id)) { done.set(t.medId, (done.get(t.medId) ?? 0) + t.qty); rows.set(t.medId, [...(rows.get(t.medId) ?? []), t]); }
  }
  return { done, rows, gen };
}
/** Amounts written in sheets and never saved: the goods are on the shelf and the app has not heard of them. */
export function unsavedOnSheets(all: Record<string, Written> | null, txs: readonly Tx[]): number {
  return Object.entries(all ?? {}).reduce((n, [at, w]) => { const { done } = refilledSince(txs, Number(at)); return n + Object.keys(w.qty ?? {}).filter((id) => !done.has(id) || w.again?.includes(id)).length; }, 0);
}
