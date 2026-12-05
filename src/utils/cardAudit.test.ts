import { describe, it, expect } from 'vitest';
import { classifyRow, totalsOf, yearAudits, auditCard, type AuditRow, cardCellOf } from './cardAudit';

const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 5); // noon-ish Bangkok
// fiscal year (BE) starts 1 Oct: 2026-10-05 → FY 2570, 2026-09-20 → FY 2569
const rows = (specs: [number, string, number, string?][]): AuditRow[] => {
  let bal = 0;
  return specs.map(([ts, type, qty, note]) => { bal += qty; return { ts, type, qty, note: note ?? '', balance: bal }; });
};

describe('classifyRow / totalsOf', () => {
  it('plain receipts, refills, expiries and counts', () => {
    expect(classifyRow({ type: 'receive_from_central', qty: 100, note: '' })).toBe('in');
    expect(classifyRow({ type: 'transfer_to_floor', qty: -40, note: '' })).toBe('out');
    expect(classifyRow({ type: 'expired', qty: -5, note: '' })).toBe('expired');
    expect(classifyRow({ type: 'count', qty: 7, note: 'นับ' })).toBe('adjust');
  });
  it('a cancelled receipt nets against RECEIVED (not filed as a count adjustment); a cancelled refill nets against ISSUED', () => {
    const t = totalsOf([
      { type: 'receive_from_central', qty: 500, note: '' },
      { type: 'count', qty: -500, note: '#abc · ยกเลิกรับเข้า หัก lot A1 500 เม็ด' },
      { type: 'transfer_to_floor', qty: -60, note: '' },
      { type: 'count', qty: 60, note: '#def · ยกเลิกเติมหน้างาน คืน substock 60 เม็ด' },
    ]);
    expect(t).toMatchObject({ received: 0, dispensed: 0, counted: 0, net: 0 });
  });
  it('on the SHELF card a refill is received, so its cancellation (−qty) nets against RECEIVED', () => {
    const t = totalsOf([
      { type: 'transfer_to_floor', qty: 60, note: '' },
      { type: 'count', qty: -60, note: '#def · ยกเลิกเติมหน้างาน หักหน้างาน 60 เม็ด' },
    ], false);
    expect(t).toMatchObject({ received: 0, dispensed: 0, counted: 0 });
  });
  it('a cancelled COUNT stays an adjustment', () => {
    expect(classifyRow({ type: 'count', qty: -3, note: '#x1 · ย้อนยอด substock กลับ 3 เม็ด' })).toBe('adjust');
  });
  it('net = received − dispensed − expired + counted', () => {
    const t = totalsOf([{ type: 'receive_from_central', qty: 100, note: '' }, { type: 'transfer_to_floor', qty: -30, note: '' }, { type: 'expired', qty: -10, note: '' }, { type: 'count', qty: 4, note: '' }]);
    expect(t.net).toBe(64);
  });
});

describe('yearAudits / auditCard', () => {
  const r = rows([
    [at(2026, 8, 1), 'receive_from_central', 1000],   // FY 2569
    [at(2026, 9, 20), 'transfer_to_floor', -300],     // FY 2569 → closing 700
    [at(2026, 10, 5), 'receive_from_central', 500],   // FY 2570 → opening 700
    [at(2026, 11, 5), 'transfer_to_floor', -200],     // closing 1,000
  ]);
  it('one line per fiscal year with opening → closing chained year to year', () => {
    const ys = yearAudits(r);
    expect(ys.map((y) => [y.fy, y.opening, y.closing, y.count])).toEqual([[2569, 0, 700, 2], [2570, 700, 1000, 2]]);
    expect(ys[0]!.continuesFromPrev).toBeNull();
    expect(ys[1]!.continuesFromPrev).toBe(true);
    expect(ys[1]!.totals).toMatchObject({ received: 500, dispensed: 200 });
  });
  it('matches the live stock → ok; a gap shows the difference', () => {
    expect(auditCard(r, 1000)).toMatchObject({ ok: true, diff: 0, computed: 1000, rows: 4 });
    const bad = auditCard(r, 880);
    expect(bad.ok).toBe(false);
    expect(bad.diff).toBe(-120);
  });
  it('finds the first entry after which the balance goes negative (where the log stops explaining the stock)', () => {
    const neg = rows([[at(2026, 8, 1), 'receive_from_central', 100], [at(2026, 8, 5), 'transfer_to_floor', -150], [at(2026, 8, 9), 'receive_from_central', 500]]);
    const a = auditCard(neg, 450);
    expect(a.firstNegative).toMatchObject({ index: 1, balance: -50 });
    expect(auditCard(r, 1000).firstNegative).toBeNull();
  });
  it('an empty ledger is trivially fine', () => {
    expect(auditCard([], 0)).toMatchObject({ ok: true, rows: 0, firstTs: null, years: [] });
  });
});

describe('cardCellOf — which column a card row belongs in', () => {
  it('a recount / manual correction is its own "adj" column, signed — never รับ/จ่าย', () => {
    expect(cardCellOf({ type: 'count', qty: -30, note: 'นับ' })).toEqual({ col: 'adj', amount: -30 });
    expect(cardCellOf({ type: 'adjust', qty: 5, note: '' }, false)).toEqual({ col: 'adj', amount: 5 });
  });
  it('real receipts / issues / expiry keep their columns, amounts positive', () => {
    expect(cardCellOf({ type: 'receive_from_central', qty: 100, note: '' })).toEqual({ col: 'in', amount: 100 });
    expect(cardCellOf({ type: 'transfer_to_floor', qty: -40, note: '' })).toEqual({ col: 'out', amount: 40 });
    expect(cardCellOf({ type: 'expired', qty: -7, note: '' })).toEqual({ col: 'out', amount: 7 });
  });
  it('a cancelled receipt stays in รับ as a NEGATIVE amount; a cancelled refill stays in จ่าย as negative (matches the totals netting)', () => {
    expect(cardCellOf({ type: 'count', qty: -100, note: '#a1 · ยกเลิกรับเข้า lot X' })).toEqual({ col: 'in', amount: -100 });
    expect(cardCellOf({ type: 'count', qty: 40, note: '#b2 · ยกเลิกเติมหน้างาน' }, true)).toEqual({ col: 'out', amount: -40 });
  });
});
