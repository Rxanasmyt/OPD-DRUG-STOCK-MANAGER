import { inclusiveDays } from '../utils/format';
import { describe, it, expect } from 'vitest';
import type { AppState, Med, Lot, Tx, UsageHistoryRecord, DailyMetrics, ParAdjustmentRecord } from '../types';
import { asMedId } from '../types';
import {
  wardOf, matchesWard, binFor, binDisplayAll, floorMinOf, isUrgentLow, missedReconcileDays, needsWarehouseRequest,
  lastReconcileDateIso, subQty, usageAnomalies, dailyUsageRate,
  daysOfStockLeft, fefoLot, toneFor, subTone, roundStep, suggestTransferQty, matchHosxpMed, suggestPar, parBreakdown,
  categoryOf, categoryStats, parAnomaliesFor, packStep, isOnStockHold, routeOf, effectiveRouteOf,
  topUsageByMed, usageByCategory, usageByMonth, leadTimeTrend, recurringStockouts, parAdjustmentOutcomes,
  discrepancyByCategory, repeatAdrReturns, frequentFloorRefills, replenishByMed,
  monthlyDaySplits, boxBreakdownLabel, halfOfMaxRounded, defaultFloorMin, isNewerVersionAvailable, hosxpMissReasons,
  isRegularlyDispensed, percentile, clampVolatility, coefficientOfVariation, effectiveSubCoverDays,
  buildReconcileMonth, parseHosxpDayReport, dedupeConsecutiveCounts, normalizeDisplayName, displayNameKey, activityForUser, transferShortfalls, wantTransferQty, lastReconcileCoveredToIso, effectiveLastCoveredTo, isPlausibleCoveredDay, APP_LIVE_FROM_ISO,
  autoSkipReason, suggestMedsForFileName, unusualDispense, hosxpReadWarnings,
} from './selectors';
import { categoryLabel } from '../data/categories';
import { DAY } from '../utils/format';

// Mirrors selectors.ts's own WEEKDAYS_PER_30_DAYS exactly (not exported — see its doc comment
// for the Thai-public-holiday real-world request this answers). These tests verify the
// resulting dailyUsageRate()/parSuggestionDailyRate()/daysOfStockLeft() numbers independently,
// same as before this constant accounted for holidays too, just against the new value.
const WEEKDAYS_PER_30_DAYS = 30 * (5 / 7) * (1 - 18 / (365 * (5 / 7)));

// Minimal, fully-typed fixture — every test overrides only the fields it cares about, so a
// future required field on Med surfaces here as a type error instead of a runtime surprise in
// this file three months from now.
function med(overrides: Partial<Omit<Med, 'id'>> & { id?: string } = {}): Med {
  const { id, ...rest } = overrides;
  return {
    id: asMedId(id ?? 'm1'), code: 'M1', name: 'Test Drug', unit: 'เม็ด', dosageForm: 'tab', price: 1,
    had: false, active: true, parSub: 100, parFloor: 50, floor: 25, bin: 'A1',
    used30: 0, usedPrev30: 0, volatility: 1,
    ...rest,
  };
}

function state(overrides: Partial<AppState> = {}): AppState {
  // Bug fix: this used to ignore `overrides` entirely (always returned the same bare
  // { lots: [], meds: [] }), so a test fixture that read state.lots for anything but the
  // default empty array would silently get nothing back — harmless while no test needed real
  // lots, but a real trap for the next test that does (see categoryStats below, which reads
  // state.lots directly for expiry-risk value).
  return { lots: [], meds: [], expiryWarnDays: 30, ...overrides } as unknown as AppState;
}

describe('wardOf / matchesWard / binFor / binDisplayAll', () => {
  it('defaults an unset ward to opd', () => {
    expect(wardOf(med())).toBe('opd');
  });

  it('matchesWard: "all" matches everything, own ward matches, other ward does not', () => {
    const m = med({ ward: 'ipd' });
    expect(matchesWard(m, 'all')).toBe(true);
    expect(matchesWard(m, 'ipd')).toBe(true);
    expect(matchesWard(m, 'opd')).toBe(false);
  });

  it('matchesWard: a shared med matches every ward filter regardless of its own ward', () => {
    const m = med({ ward: 'opd', shared: true });
    expect(matchesWard(m, 'ipd')).toBe(true);
  });

  it('binFor: shared med with a distinct IPD bin shows binIpd only when asked from ipd', () => {
    const m = med({ bin: 'A1', shared: true, binIpd: 'B2' });
    expect(binFor(m, 'opd')).toBe('A1');
    expect(binFor(m, 'ipd')).toBe('B2');
  });

  it('binFor: a shared med with no distinct binIpd falls back to the one bin for both wards', () => {
    const m = med({ bin: 'A1', shared: true });
    expect(binFor(m, 'ipd')).toBe('A1');
  });

  it('binDisplayAll: combines both codes only when they genuinely differ', () => {
    expect(binDisplayAll(med({ bin: 'A1', shared: true, binIpd: 'B2' }))).toBe('A1/B2');
    expect(binDisplayAll(med({ bin: 'A1', shared: true, binIpd: 'A1' }))).toBe('A1');
    expect(binDisplayAll(med({ bin: 'A1' }))).toBe('A1');
  });
});

describe('categoryOf / categoryLabel', () => {
  it('falls back to "other" for a med with no category set', () => {
    expect(categoryOf(med())).toBe('other');
  });

  it('returns the med\'s own category id when set', () => {
    expect(categoryOf(med({ category: 'antimicrobial' }))).toBe('antimicrobial');
  });

  it('categoryLabel resolves a known id and falls back for an unknown/missing one', () => {
    expect(categoryLabel('antimicrobial')).toBe('ยาต้านจุลชีพ (ปฏิชีวนะ/เชื้อรา/ไวรัส)');
    expect(categoryLabel('not-a-real-id')).toBe('อื่นๆ / ยังไม่ระบุหมวด');
    expect(categoryLabel(undefined)).toBe('อื่นๆ / ยังไม่ระบุหมวด');
  });
});

describe('routeOf', () => {
  it('falls back to "other" for a med with no route set', () => {
    expect(routeOf(med())).toBe('other');
  });

  it('returns the med\'s own route when set', () => {
    expect(routeOf(med({ route: 'oral' }))).toBe('oral');
    expect(routeOf(med({ route: 'injection' }))).toBe('injection');
    expect(routeOf(med({ route: 'other' }))).toBe('other');
  });
});

describe('effectiveRouteOf', () => {
  // Regression for the real friction report: routeOf() alone left the ENTIRE pre-existing
  // formulary unclassified (none of it has `route` set), requiring a manual per-med chip or an
  // admin bulk-action click before TransferScreen's route grouping did anything visible. See
  // effectiveRouteOf()'s own doc comment in selectors.ts.
  it('falls back to a live suggestRoute() guess when route is unset', () => {
    expect(effectiveRouteOf(med({ unit: 'Vial', name: 'Cefazolin 1g' }))).toBe('injection');
    expect(effectiveRouteOf(med({ unit: 'เม็ด', name: 'Paracetamol 500mg' }))).toBe('oral');
  });

  it('a med\'s own explicit route always wins over the live guess, even a contradictory one', () => {
    expect(effectiveRouteOf(med({ unit: 'Vial', name: 'Cefazolin 1g', route: 'other' }))).toBe('other');
  });

  // Real-world request (this round): "ยังไม่มียาพ่น ยาทาภายนอก ยาหยอดตา ยาป้าย ยาหยอดหู" — a
  // cream/ointment now gets a confident 'topical' guess instead of falling through to 'other'.
  it('falls back to a live topical guess for a cream/ointment, not "other"', () => {
    expect(effectiveRouteOf(med({ unit: 'Tube', dosageForm: 'Cream', name: 'Hydrocortisone Cream' }))).toBe('topical');
  });

  it('falls back to "other" when neither an explicit route nor a confident guess exists', () => {
    // "SOLUTIONS" alone is genuinely ambiguous (see routeSuggest.ts's own comment) — this is
    // the real formulary case that still, correctly, isn't confident enough to guess.
    expect(effectiveRouteOf(med({ unit: 'Bag', dosageForm: 'Solution', name: 'Normal Saline Solution' }))).toBe('other');
  });
});

describe('categoryStats', () => {
  it('rolls up meds into their category — count, low-stock, and value', () => {
    const meds = [
      med({ id: 'a', category: 'pain', floor: 5, floorMin: 10, price: 2, used30: 3 }), // low
      med({ id: 'b', category: 'pain', floor: 20, floorMin: 10, price: 3, used30: 1 }), // not low
      med({ id: 'c', category: 'cardio', floor: 15, floorMin: 5, price: 10, used30: 0 }),
    ];
    const rows = categoryStats(state({ meds }), meds, 30);
    const pain = rows.find((r) => r.id === 'pain')!;
    const cardio = rows.find((r) => r.id === 'cardio')!;
    expect(pain.meds).toBe(2);
    expect(pain.low).toBe(1);
    expect(pain.value).toBe(5 * 2 + 20 * 3); // (floor + substock=0) * price, summed
    expect(pain.used30).toBe(4);
    expect(cardio.meds).toBe(1);
    expect(cardio.low).toBe(0);
  });

  it('uncategorized meds fall into the "other" bucket, never dropped', () => {
    const meds = [med({ id: 'x', category: undefined })];
    const rows = categoryStats(state({ meds }), meds, 30);
    expect(rows.map((r) => r.id)).toEqual(['other']);
  });

  it('at-risk value comes from real lots expiring within the warn window, not from floor', () => {
    const meds = [med({ id: 'a', category: 'pain', price: 5 })];
    const soon = Date.now() + 5 * 24 * 60 * 60 * 1000; // 5 days out
    const far = Date.now() + 200 * 24 * 60 * 60 * 1000;
    const lots = [
      { id: 'l1', code: 'L1', medId: 'a', lotNo: '1', exp: soon, qty: 10, loc: 'A1' },
      { id: 'l2', code: 'L2', medId: 'a', lotNo: '2', exp: far, qty: 100, loc: 'A1' },
    ] as unknown as Lot[];
    const rows = categoryStats(state({ meds, lots }), meds, 30);
    expect(rows[0].atRisk).toBe(10 * 5); // only the soon-expiring lot counts
  });

  it('returns rows in DRUG_CATEGORIES order, not sorted by value', () => {
    // 'emergency' is listed well after 'pain' in DRUG_CATEGORIES despite having the bigger
    // value here — order must still follow the fixed list, not the numbers.
    const meds = [
      med({ id: 'a', category: 'emergency', floor: 1000, price: 100 }),
      med({ id: 'b', category: 'pain', floor: 1, price: 1 }),
    ];
    const rows = categoryStats(state({ meds }), meds, 30);
    expect(rows.map((r) => r.id)).toEqual(['pain', 'emergency']);
  });
});

describe('floorMinOf', () => {
  it('uses the real floorMin when set, even if 0', () => {
    expect(floorMinOf(med({ floorMin: 0, parFloor: 100 }))).toBe(0);
    expect(floorMinOf(med({ floorMin: 12, parFloor: 100 }))).toBe(12);
  });

  it('defaults to a rounded ~50% of parFloor when floorMin is unset', () => {
    // Regression guard for the bug this function's own comment describes: a naive
    // Math.round(parFloor*0.5) would give an odd-looking 43 here — roundStep-style
    // rounding should land on a clean 45.
    expect(floorMinOf(med({ parFloor: 86 }))).toBe(45);
    expect(floorMinOf(med({ parFloor: 0 }))).toBe(0);
  });

  it('falls back to the 50%-of-Max default (not a clamp to exactly Max) when a hand-set floorMin ended up above the med\'s current parFloor', () => {
    // Regression guard for a real, observed case: applyOnePar/applyAllSuggested ("ใช้ par ที่
    // แนะนำ", AppContext.tsx) can lower parFloor (Max) from real usage statistics with no
    // cross-check against the med's existing hand-set floorMin (Min), leaving "Min 400 / Max
    // 110" live. A first fix clamped this down to exactly 110 (Math.min) — still wrong, since
    // Min === Max reads as permanently "ต่ำกว่า Min" the instant the shelf isn't 100% full, same
    // practical effect as the original bug, and MedsScreen's edit form would silently bake that
    // 110 in as an explicit stored floorMin the next time someone merely opened and saved it.
    // halfOfMaxRounded(110) = round(55/5)*5 = 55 — the same default an unset floorMin gets.
    expect(floorMinOf(med({ floorMin: 400, parFloor: 110 }))).toBe(55);
    // A normal, already-consistent pair must be untouched.
    expect(floorMinOf(med({ floorMin: 40, parFloor: 110 }))).toBe(40);
    // Explicitly set equal to Max is a legitimate, deliberate choice (MedsScreen's own edit-form
    // validation only blocks STRICTLY greater) — must not also be defaulted away.
    expect(floorMinOf(med({ floorMin: 110, parFloor: 110 }))).toBe(110);
  });
});

describe('halfOfMaxRounded — strictly-below-parFloor edge case', () => {
  it('never returns a value equal to or above a tiny positive parFloor (1 or 2)', () => {
    // Bug fix: Math.round(0.5/1)*1 rounds back UP to exactly 1, silently breaking this
    // function's own "always strictly below a positive Max" contract — surfaced by suggestPar()'s
    // min-vs-floor safety net once a very-low-use med's suggested floor itself lands at 1 (see
    // its own "never lands at or above the suggested floor" test below).
    expect(halfOfMaxRounded(1)).toBe(0);
    expect(halfOfMaxRounded(2)).toBeLessThan(2);
  });

  it('is unaffected for every normal (non-degenerate) parFloor', () => {
    expect(halfOfMaxRounded(110)).toBe(55);
    expect(halfOfMaxRounded(10)).toBe(5);
  });
});

describe('subQty / fefoLot', () => {
  const st = { lots: [
    { id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 300, qty: 10, loc: 'x' },
    { id: 'l2', code: 'L2', medId: 'm1', lotNo: '2', exp: 100, qty: 5, loc: 'x' },
    { id: 'l3', code: 'L3', medId: 'm1', lotNo: '3', exp: 200, qty: 0, loc: 'x' }, // depleted
    { id: 'l4', code: 'L4', medId: 'other', lotNo: '4', exp: 100, qty: 999, loc: 'x' },
  ] } as unknown as AppState;

  it('subQty sums only lots for the given med', () => {
    expect(subQty(st, asMedId('m1'))).toBe(15);
    expect(subQty(st, asMedId('nonexistent'))).toBe(0);
  });

  it('subQty stays correct across different state objects (WeakMap index cache does not cross-contaminate)', () => {
    const other = { ...st, lots: [
      { id: 'x1', code: 'X1', medId: 'm1', lotNo: '1', exp: 300, qty: 42, loc: 'x' },
    ] } as unknown as AppState;
    expect(subQty(st, asMedId('m1'))).toBe(15); // unchanged
    expect(subQty(other, asMedId('m1'))).toBe(42); // different lots array, different answer
    expect(subQty(st, asMedId('m1'))).toBe(15); // still correct after querying a different state
  });

  it('fefoLot picks the soonest-expiring lot that still has stock (first-expired-first-out)', () => {
    const l = fefoLot(st, asMedId('m1'));
    expect(l?.id).toBe('l2'); // exp 100, earliest among qty>0 lots (l3 is depleted)
  });

  it('fefoLot treats a lot with missing exp as unknown/lowest-priority, not most-urgent', () => {
    const stWithUnknownExp = { ...st, lots: [
      { id: 'known', code: 'K', medId: 'm2', lotNo: '1', exp: 500, qty: 10, loc: 'x' },
      { id: 'unknown', code: 'U', medId: 'm2', lotNo: '2', exp: undefined as unknown as number, qty: 10, loc: 'x' },
    ] } as unknown as AppState;
    // A missing exp used to coerce to NaN (or 0 in the transaction path) and could sort FIRST,
    // ahead of a lot with a real near-term expiry — exactly backwards for FEFO.
    expect(fefoLot(stWithUnknownExp, asMedId('m2'))?.id).toBe('known');
  });
});

describe('usageAnomalies', () => {
  it('flags a swing at/above the threshold in either direction, ignores drugs below it', () => {
    const meds = [
      med({ id: 'up', used30: 140, usedPrev30: 100 }),   // +40% — exactly at default threshold
      med({ id: 'down', used30: 50, usedPrev30: 100 }),  // -50%
      med({ id: 'flat', used30: 105, usedPrev30: 100 }), // +5% — below threshold
      med({ id: 'new', used30: 50, usedPrev30: 0 }),     // no baseline — never an "anomaly"
      med({ id: 'inactive', active: false, used30: 500, usedPrev30: 10 }),
    ];
    const out = usageAnomalies(meds);
    const ids = out.map((a) => a.med.id);
    expect(ids).toContain('up');
    expect(ids).toContain('down');
    expect(ids).not.toContain('flat');
    expect(ids).not.toContain('new');
    expect(ids).not.toContain('inactive');
    expect(out.find((a) => a.med.id === 'up')?.direction).toBe('up');
    expect(out.find((a) => a.med.id === 'down')?.direction).toBe('down');
  });

  it('sorts by the size of the swing, largest first', () => {
    const meds = [
      med({ id: 'small', used30: 141, usedPrev30: 100 }),
      med({ id: 'big', used30: 300, usedPrev30: 100 }),
    ];
    const out = usageAnomalies(meds);
    expect(out.map((a) => a.med.id)).toEqual(['big', 'small']);
  });
});

// Real-world request: "เก็บสถิติการใช้ยาแต่ละวัน...Top 100...ใช้ยากลุ่มไหนเยอะ...กราฟรายเดือน" — these
// three pure aggregators are what the new "📈 สถิติการใช้ยา" tab (ReportScreen.tsx) feeds through
// after fetchUsageHistory returns whatever UsageHistoryRecord rows matched the caller's date
// range; the fetch/date-filtering itself needs Firestore and is covered separately in
// AppContext.commit.test.tsx.
function usageRec(overrides: Partial<UsageHistoryRecord> = {}): UsageHistoryRecord {
  return {
    medId: 'm1', medName: 'Drug A', unit: 'เม็ด', category: 'pain',
    qty: 100, value: 1000, periodFrom: '2026-01-01', periodTo: '2026-01-31', periodDays: 31,
    importedAt: 0, monthKey: '2026-01',
    ...overrides,
  };
}

describe('topUsageByMed', () => {
  it('sums every record for the same drug across periods, ranks by the requested metric, and keeps its real unit', () => {
    const records = [
      usageRec({ medId: 'a', medName: 'Drug A', unit: 'เม็ด', qty: 100, value: 500, monthKey: '2026-01' }),
      usageRec({ medId: 'a', medName: 'Drug A', unit: 'เม็ด', qty: 50, value: 250, monthKey: '2026-02' }),
      usageRec({ medId: 'b', medName: 'Drug B', unit: 'ขวด', qty: 200, value: 100, monthKey: '2026-01' }),
    ];
    const byQty = topUsageByMed(records, 'qty');
    expect(byQty[0]).toMatchObject({ medId: 'b', qty: 200, value: 100, unit: 'ขวด' });
    expect(byQty[1]).toMatchObject({ medId: 'a', qty: 150, value: 750, unit: 'เม็ด' });

    const byValue = topUsageByMed(records, 'value');
    expect(byValue[0].medId).toBe('a'); // 750 บาท > 100 บาท, even though its qty ranks lower
  });

  it('caps the result at `limit`', () => {
    const records = Array.from({ length: 5 }, (_, i) => usageRec({ medId: 'm' + i, qty: 10 - i }));
    expect(topUsageByMed(records, 'qty', 3)).toHaveLength(3);
  });
});

describe('usageByCategory', () => {
  it('sums qty/value across different drugs sharing a category, sorted by value descending', () => {
    const records = [
      usageRec({ medId: 'a', category: 'pain', value: 100 }),
      usageRec({ medId: 'b', category: 'pain', value: 50 }),
      usageRec({ medId: 'c', category: 'antimicrobial', value: 900 }),
    ];
    const out = usageByCategory(records);
    expect(out).toEqual([
      { category: 'antimicrobial', qty: 100, value: 900 },
      { category: 'pain', qty: 200, value: 150 },
    ]);
  });
});

describe('discrepancyByCategory', () => {
  function tx(overrides: Partial<Tx> = {}): Tx {
    return { id: 't1', type: 'adjust', name: 'Test Drug', qty: -1, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now(), ...overrides };
  }

  it('groups rows by the matched med\'s category, counting per type, sorted by total count descending', () => {
    const meds = [
      med({ id: 'a', name: 'Paracetamol', category: 'pain' }),
      med({ id: 'b', name: 'Amoxicillin', category: 'antimicrobial' }),
    ];
    const rows = [
      tx({ id: 't1', medId: 'a', type: 'adjust' }),
      tx({ id: 't2', medId: 'a', type: 'expired' }),
      tx({ id: 't3', medId: 'b', type: 'damaged' }),
    ];
    const out = discrepancyByCategory(rows, meds);
    expect(out).toEqual([
      { category: 'pain', count: 2, byType: { adjust: 1, expired: 1 } },
      { category: 'antimicrobial', count: 1, byType: { damaged: 1 } },
    ]);
  });

  it('falls back to matching by name when medId is absent, only if the name is unambiguous', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol', category: 'pain' })];
    const rows = [tx({ name: 'Paracetamol', type: 'count' })];
    const out = discrepancyByCategory(rows, meds);
    expect(out).toEqual([{ category: 'pain', count: 1, byType: { count: 1 } }]);
  });

  it('skips a row with no medId whose name matches two different active meds — same disambiguation fetchStockAsOf already uses', () => {
    const meds = [
      med({ id: 'a', name: 'Same Name', category: 'pain' }),
      med({ id: 'b', name: 'Same Name', category: 'antimicrobial' }),
    ];
    const rows = [tx({ name: 'Same Name', type: 'adjust' })];
    expect(discrepancyByCategory(rows, meds)).toEqual([]);
  });

  it('skips a row that cannot be matched to any live med at all', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol', category: 'pain' })];
    const rows = [tx({ name: 'Nonexistent Drug', type: 'adjust' })];
    expect(discrepancyByCategory(rows, meds)).toEqual([]);
  });
});

describe('repeatAdrReturns', () => {
  const ADR = 'แพ้ยา/ผลข้างเคียงการรักษา';
  function tx(overrides: Partial<Tx> = {}): Tx {
    return { id: 't1', type: 'return', name: 'Test Drug', qty: -1, unit: 'เม็ด', by: 'ทดสอบ', ts: 1000, ...overrides };
  }

  it('flags a med with 2+ ADR-reason returns, sorted by count descending', () => {
    const meds = [
      med({ id: 'a', name: 'Paracetamol' }),
      med({ id: 'b', name: 'Amoxicillin' }),
    ];
    const rows = [
      tx({ id: 't1', medId: 'a', reason: ADR, qty: -2, ts: 1000 }),
      tx({ id: 't2', medId: 'a', reason: ADR, qty: -1, ts: 2000 }),
      tx({ id: 't3', medId: 'a', reason: ADR, qty: -1, ts: 3000 }),
      tx({ id: 't4', medId: 'b', reason: ADR, qty: -1, ts: 1500 }),
      tx({ id: 't5', medId: 'b', reason: ADR, qty: -1, ts: 2500 }),
    ];
    const out = repeatAdrReturns(rows, meds);
    expect(out).toEqual([
      { medId: 'a', medName: 'Paracetamol', count: 3, totalQty: 4, lastTs: 3000 },
      { medId: 'b', medName: 'Amoxicillin', count: 2, totalQty: 2, lastTs: 2500 },
    ]);
  });

  it('does not flag a med with only a single ADR return — one-off reaction is not a pattern', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol' })];
    const rows = [tx({ medId: 'a', reason: ADR })];
    expect(repeatAdrReturns(rows, meds)).toEqual([]);
  });

  it('ignores a non-return type even if it happens to carry the same reason string', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol' })];
    const rows = [
      tx({ id: 't1', type: 'adjust', medId: 'a', reason: ADR }),
      tx({ id: 't2', type: 'adjust', medId: 'a', reason: ADR }),
    ];
    expect(repeatAdrReturns(rows, meds)).toEqual([]);
  });

  it('ignores a return with a different reason', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol' })];
    const rows = [
      tx({ id: 't1', medId: 'a', reason: 'Non-compliance' }),
      tx({ id: 't2', medId: 'a', reason: 'Non-compliance' }),
    ];
    expect(repeatAdrReturns(rows, meds)).toEqual([]);
  });

  it('falls back to matching by name when medId is absent, only if the name is unambiguous', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol' })];
    const rows = [
      tx({ id: 't1', name: 'Paracetamol', reason: ADR }),
      tx({ id: 't2', name: 'Paracetamol', reason: ADR }),
    ];
    expect(repeatAdrReturns(rows, meds)).toEqual([
      { medId: 'a', medName: 'Paracetamol', count: 2, totalQty: 2, lastTs: 1000 },
    ]);
  });

  it('skips a row with no medId whose name matches two different active meds', () => {
    const meds = [
      med({ id: 'a', name: 'Same Name' }),
      med({ id: 'b', name: 'Same Name' }),
    ];
    const rows = [
      tx({ id: 't1', name: 'Same Name', reason: ADR }),
      tx({ id: 't2', name: 'Same Name', reason: ADR }),
    ];
    expect(repeatAdrReturns(rows, meds)).toEqual([]);
  });
});

describe('usageByMonth', () => {
  it('sums qty/value per monthKey and sorts chronologically', () => {
    const records = [
      usageRec({ monthKey: '2026-03', value: 10 }),
      usageRec({ monthKey: '2026-01', value: 20 }),
      usageRec({ monthKey: '2026-01', value: 5 }),
    ];
    const out = usageByMonth(records);
    expect(out).toEqual([
      { monthKey: '2026-01', qty: 200, value: 25 },
      { monthKey: '2026-03', qty: 100, value: 10 },
    ]);
  });
});

// Regression for a system-analysis follow-up (not a direct user request): a multi-month usage
// import used to count its entire qty wholly under its start month — see monthlyDaySplits()'s
// own doc comment (selectors.ts) and UsageHistoryRecord's (types.ts).
describe('monthlyDaySplits', () => {
  it('returns one chunk for a period that stays within a single calendar month', () => {
    expect(monthlyDaySplits('2026-01-01', '2026-01-31')).toEqual([{ monthKey: '2026-01', days: 31 }]);
  });

  it('splits a period spanning 3 calendar months into one chunk per month, with the real day-count of each', () => {
    // 2026-01-15..2026-03-10: Jan 15-31 (17 days), Feb 1-28 (28 days, 2026 not a leap year), Mar 1-10 (10 days).
    expect(monthlyDaySplits('2026-01-15', '2026-03-10')).toEqual([
      { monthKey: '2026-01', days: 17 },
      { monthKey: '2026-02', days: 28 },
      { monthKey: '2026-03', days: 10 },
    ]);
  });

  it('every chunk\'s days sum back to the exact total period length', () => {
    const splits = monthlyDaySplits('2025-11-20', '2026-02-05');
    const total = splits.reduce((s, c) => s + c.days, 0);
    // 2025-11-20 to 2026-02-05 inclusive = 78 days.
    expect(total).toBe(78);
  });

  it('handles a period crossing a calendar-year boundary correctly', () => {
    expect(monthlyDaySplits('2025-12-20', '2026-01-10')).toEqual([
      { monthKey: '2025-12', days: 12 },
      { monthKey: '2026-01', days: 10 },
    ]);
  });
});

// Real-world request: "ทำยังไงให้การเบิกเติมยาเสถียรที่สุด" — leadTimeTrend/recurringStockouts
// (fed by scripts/collect-daily-metrics.mjs's dailyMetrics snapshots) and parAdjustmentOutcomes
// (fed by applyOnePar/applyAllSuggested's parAdjustments records) are the three new ReportScreen
// "🧠 วิเคราะห์อัตโนมัติ" tab cards covering that request. All pure aggregation — the
// fetch/date-filtering itself needs Firestore and is covered separately in
// AppContext.commit.test.tsx.
function dm(overrides: Partial<DailyMetrics> = {}): DailyMetrics {
  return {
    date: '2026-01-01', generatedAt: 0, activeMedCount: 0, totalFloorQty: 0, totalSubQty: 0,
    totalStockValue: 0, lowStockCount: 0, urgentLowCount: 0, nearExpiryValue: 0, expiredValue: 0,
    receivedQty: 0, receivedCount: 0, transferredQty: 0, dispensedQty: 0, adjustQty: 0, txCount: 0,
    receiveLeadTimeAvgHours: null, receiveApprovedCount: 0, receivePendingBacklog: 0,
    parErrorCount: 0, parReviewCount: 0, countDiscrepancyCount: 0, hosxpUnmatchedCount: 0, reconciledToday: true,
    activeUserCount: 0, txByUser: {}, stockoutCount: 0, usedMedCount: 0,
    ...overrides,
  };
}

describe('leadTimeTrend', () => {
  it('flags degraded when the last 7 days run >=50% slower (weighted) than everything before, regardless of input order', () => {
    const prior = Array.from({ length: 23 }, (_, i) => dm({ date: '2026-01-' + String(i + 1).padStart(2, '0'), receiveLeadTimeAvgHours: 2, receiveApprovedCount: 1 }));
    const recent = Array.from({ length: 7 }, (_, i) => dm({ date: '2026-01-' + String(i + 24).padStart(2, '0'), receiveLeadTimeAvgHours: 4, receiveApprovedCount: 1 }));
    // Shuffled input — the function must sort by date itself, not trust caller order.
    const rows = [...recent, ...prior].reverse();
    const out = leadTimeTrend(rows);
    expect(out).toMatchObject({ recentAvgHours: 4, priorAvgHours: 2, changePct: 1, degraded: true });
  });

  it('returns null when either window has zero approvals to average, rather than a misleading 0', () => {
    const rows = Array.from({ length: 30 }, (_, i) => dm({ date: '2026-01-' + String(i + 1).padStart(2, '0'), receiveApprovedCount: 0 }));
    expect(leadTimeTrend(rows)).toBeNull();
  });

  it('does not flag a mild slowdown under the threshold', () => {
    const prior = Array.from({ length: 23 }, (_, i) => dm({ date: '2026-01-' + String(i + 1).padStart(2, '0'), receiveLeadTimeAvgHours: 2, receiveApprovedCount: 1 }));
    const recent = Array.from({ length: 7 }, (_, i) => dm({ date: '2026-01-' + String(i + 24).padStart(2, '0'), receiveLeadTimeAvgHours: 2.2, receiveApprovedCount: 1 }));
    expect(leadTimeTrend([...prior, ...recent])?.degraded).toBe(false);
  });
});

describe('recurringStockouts', () => {
  it('flags only a med appearing on at least `minDays` different days, and excludes an inactive med', () => {
    const meds = [
      med({ id: 'frequent', active: true }),
      med({ id: 'once', active: true }),
      med({ id: 'inactive-but-frequent', active: false }),
    ];
    const rows = [
      dm({ date: '2026-01-01', stockoutMedIds: ['frequent', 'inactive-but-frequent'] }),
      dm({ date: '2026-01-02', stockoutMedIds: ['frequent', 'inactive-but-frequent'] }),
      dm({ date: '2026-01-03', stockoutMedIds: ['frequent', 'inactive-but-frequent', 'once'] }),
    ];
    const out = recurringStockouts(rows, meds);
    expect(out).toEqual([{ med: meds[0], dayCount: 3, totalDays: 3 }]);
  });

  it('treats a day with no stockoutMedIds field (pre-rollout snapshot) as an empty day, not an error', () => {
    const meds = [med({ id: 'm1', active: true })];
    const rows = [dm({ date: '2026-01-01' }), dm({ date: '2026-01-02' })]; // no stockoutMedIds at all
    expect(recurringStockouts(rows, meds)).toEqual([]);
  });
});

describe('frequentFloorRefills', () => {
  it('flags a med refilled on average more than once every 2 days, sorted by rate descending, excluding an inactive med', () => {
    const meds = [
      med({ id: 'frequent', active: true }),
      med({ id: 'occasional', active: true }),
      med({ id: 'inactive-but-frequent', active: false }),
    ];
    // 3 days fetched: "frequent" totals 5 events (1.67/day, well past the 0.5 default),
    // "occasional" totals 1 event (0.33/day, below threshold).
    const rows = [
      dm({ date: '2026-01-01', floorRefillCounts: { frequent: 2, 'inactive-but-frequent': 3 } }),
      dm({ date: '2026-01-02', floorRefillCounts: { frequent: 2, occasional: 1 } }),
      dm({ date: '2026-01-03', floorRefillCounts: { frequent: 1 } }),
    ];
    const out = frequentFloorRefills(rows, meds);
    expect(out).toEqual([{ med: meds[0], eventCount: 5, totalDays: 3, perDay: 5 / 3 }]);
  });

  it('treats a day with no floorRefillCounts field (pre-rollout snapshot) as an empty day, not an error', () => {
    const meds = [med({ id: 'm1', active: true })];
    const rows = [dm({ date: '2026-01-01' }), dm({ date: '2026-01-02' })]; // no floorRefillCounts at all
    expect(frequentFloorRefills(rows, meds)).toEqual([]);
  });

  it('respects a custom minPerDay threshold', () => {
    const meds = [med({ id: 'm1', active: true })];
    const rows = [dm({ date: '2026-01-01', floorRefillCounts: { m1: 1 } }), dm({ date: '2026-01-02' })]; // 0.5/day
    expect(frequentFloorRefills(rows, meds, 0.5)).toEqual([{ med: meds[0], eventCount: 1, totalDays: 2, perDay: 0.5 }]);
    expect(frequentFloorRefills(rows, meds, 0.6)).toEqual([]);
  });
});

describe('replenishByMed', () => {
  function tx(overrides: Partial<Tx> = {}): Tx {
    return { id: 't1', type: 'transfer_to_floor', name: 'Test Drug', qty: -1, unit: 'เม็ด', by: 'ทดสอบ', ts: Date.now(), ...overrides };
  }

  it('aggregates event count/qty/value per med, sorted by total value descending', () => {
    const meds = [
      med({ id: 'cheap', name: 'Cheap Drug', price: 1, category: 'pain' }),
      med({ id: 'expensive', name: 'Expensive Drug', price: 100, category: 'antimicrobial' }),
    ];
    const rows = [
      tx({ id: 't1', medId: 'cheap', name: 'Cheap Drug', qty: -500 }),
      tx({ id: 't2', medId: 'expensive', name: 'Expensive Drug', qty: -10 }),
      tx({ id: 't3', medId: 'expensive', name: 'Expensive Drug', qty: -5 }),
    ];
    const out = replenishByMed(rows, meds, 5);
    // expensive: 2 events, qty 15, value 1500 — outranks cheap (1 event, qty 500, value 500)
    // despite the smaller raw quantity, since value (not qty) is what this is sorted on.
    expect(out).toEqual([
      { medId: 'expensive', medName: 'Expensive Drug', unit: 'เม็ด', category: 'antimicrobial', eventCount: 2, totalQty: 15, totalValue: 1500, perDay: 2 / 5 },
      { medId: 'cheap', medName: 'Cheap Drug', unit: 'เม็ด', category: 'pain', eventCount: 1, totalQty: 500, totalValue: 500, perDay: 1 / 5 },
    ]);
  });

  it('uses the absolute qty even when a row was logged with a negative sign', () => {
    const meds = [med({ id: 'm1', name: 'Test Drug', price: 2 })];
    const rows = [tx({ medId: 'm1', qty: -30 })];
    const out = replenishByMed(rows, meds, 1);
    expect(out[0].totalQty).toBe(30);
    expect(out[0].totalValue).toBe(60);
  });

  it('falls back to matching by name when medId is absent, only if the name is unambiguous', () => {
    const meds = [med({ id: 'a', name: 'Paracetamol', price: 1 })];
    const rows = [tx({ name: 'Paracetamol', qty: -1 })];
    expect(replenishByMed(rows, meds, 1)).toEqual([
      { medId: 'a', medName: 'Paracetamol', unit: 'เม็ด', category: expect.any(String), eventCount: 1, totalQty: 1, totalValue: 1, perDay: 1 },
    ]);
  });

  it('skips a row with no medId whose name matches two different active meds — same disambiguation discrepancyByCategory already uses', () => {
    const meds = [med({ id: 'a', name: 'Same Name' }), med({ id: 'b', name: 'Same Name' })];
    const rows = [tx({ name: 'Same Name', qty: -1 })];
    expect(replenishByMed(rows, meds, 1)).toEqual([]);
  });

  it('clamps totalDays to at least 1 so perDay never divides by zero', () => {
    const meds = [med({ id: 'm1', name: 'Test Drug' })];
    const rows = [tx({ medId: 'm1', qty: -1 })];
    expect(replenishByMed(rows, meds, 0)[0].perDay).toBe(1);
  });
});

function parAdj(overrides: Partial<ParAdjustmentRecord> = {}): ParAdjustmentRecord {
  return {
    medId: 'a', medName: 'Drug A', category: 'pain',
    beforeFloor: 100, beforeSub: 500, afterFloor: 150, afterSub: 600,
    used30AtAdjust: 200, usedPrev30AtAdjust: 100,
    adjustedAt: Date.now() - 20 * DAY, adjustedBy: 'admin',
    ...overrides,
  };
}

describe('parAdjustmentOutcomes', () => {
  it('classifies still_volatile/stable/too_recent/med_gone correctly', () => {
    const meds = [
      med({ id: 'a', used30: 170, usedPrev30: 100 }), // +70% swing today — still volatile
      med({ id: 'b', used30: 105, usedPrev30: 100 }), // +5% — calmed down
      med({ id: 'c', used30: 100, usedPrev30: 100 }),
      // 'd' intentionally absent from meds — simulates a deleted/deactivated med.
    ];
    const records = [
      parAdj({ medId: 'a', adjustedAt: Date.now() - 20 * DAY }),
      parAdj({ medId: 'b', adjustedAt: Date.now() - 20 * DAY }),
      parAdj({ medId: 'c', adjustedAt: Date.now() - 5 * DAY }), // too recent — not matured yet
      parAdj({ medId: 'd', adjustedAt: Date.now() - 20 * DAY }),
    ];
    const out = parAdjustmentOutcomes(records, meds);
    expect(out.find((o) => o.record.medId === 'a')?.status).toBe('still_volatile');
    expect(out.find((o) => o.record.medId === 'b')?.status).toBe('stable');
    expect(out.find((o) => o.record.medId === 'c')?.status).toBe('too_recent');
    expect(out.find((o) => o.record.medId === 'd')?.status).toBe('med_gone');
  });

  it('keeps only the TRULY latest record per med (by adjustedAt), not whichever is first in the input array', () => {
    const meds = [med({ id: 'e', used30: 100, usedPrev30: 100 })];
    const records = [
      // Oldest listed FIRST — if the dedup kept "first seen" instead of comparing adjustedAt,
      // this stale record (already matured) would wrongly win over the real latest below,
      // which hasn't matured yet.
      parAdj({ medId: 'e', adjustedAt: Date.now() - 100 * DAY }),
      parAdj({ medId: 'e', adjustedAt: Date.now() - 5 * DAY }), // the real latest — too recent
    ];
    const out = parAdjustmentOutcomes(records, meds);
    expect(out).toHaveLength(1);
    expect(out[0].status).toBe('too_recent');
  });
});

// Regression test for a real request: "min max par ต้องตัดวันหยุดนักขัตฤกษ์ด้วยมั้ย เนื่องจากมีการ
// ใช้ยาน้อย...เราสามารถคาดการณ์วันหยุดนักขัตฤกษ์ได้มั้ย การมาใส่ตารางเองเป็นการเพิ่มงาน" — see
// WEEKDAYS_PER_30_DAYS's own doc comment (selectors.ts) for the full reasoning: a flat statistical
// holiday discount (no calendar, no admin data entry) instead of a maintained per-day table.
describe('dailyUsageRate — Thai-public-holiday-adjusted divisor', () => {
  it('divides by the holiday-adjusted weekday count (≈19.95/30 days), not the plain 5/7 weekday fraction (≈21.43)', () => {
    const naiveRate = 300 / (30 * (5 / 7));
    const rate = dailyUsageRate(med({ used30: 300 }));
    // The new rate must be measurably HIGHER than the pre-fix naive one — fewer assumed working
    // days behind the same real used30 total means more usage per real working day, not less
    // (see the constant's own comment on why this is the correct direction).
    expect(rate).toBeGreaterThan(naiveRate);
    expect(rate).toBeCloseTo(300 / WEEKDAYS_PER_30_DAYS, 6);
  });
});

describe('daysOfStockLeft', () => {
  it('returns null when there is no usage rate to project from (used30 <= 0)', () => {
    expect(daysOfStockLeft(state(), med({ used30: 0 }))).toBeNull();
  });

  it('projects days remaining from combined floor + substock at the current weekday-adjusted daily rate', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 30, loc: 'x' }] } as unknown as AppState;
    // floor 30 + substock 30 = 60 on hand; used30=30 -> daily = 30 / WEEKDAYS_PER_30_DAYS ≈
    // 1.5/day -> round(60 / 1.5) = 40 days — NOT the naive used30/30 = 1/day -> 60 days (see
    // dailyUsageRate()'s doc comment for why the divisor isn't a flat 30).
    expect(daysOfStockLeft(st, med({ id: 'm1', floor: 30, used30: 30 }))).toBe(40);
  });
});

describe('toneFor', () => {
  // Bug fix: a `Math.max(1, parFloor)` guard used to just prevent a NaN crash without forcing
  // a real verdict — for a med with par never configured (parFloor: 0), the ratio degenerated
  // to the raw floor qty itself (floor/1), so e.g. floor:5 read as 5/1=5 >= 0.75 and showed a
  // confidently wrong "green/healthy" tone despite par never having been set at all. An
  // unconfigured par is never a health verdict either way — amber ("needs a look"), always.
  it('never divides by zero for a med with parFloor still 0 (new, not-yet-configured), and never claims "healthy"', () => {
    expect(() => toneFor(med({ parFloor: 0, floor: 5 }))).not.toThrow();
    expect(toneFor(med({ parFloor: 0, floor: 5 }))).toBe('var(--amber)');
    expect(toneFor(med({ parFloor: 0, floor: 0 }))).toBe('var(--amber)');
  });

  it('thresholds at the documented 34%/75% of par', () => {
    expect(toneFor(med({ parFloor: 100, floor: 33 }))).toBe('var(--red)');
    expect(toneFor(med({ parFloor: 100, floor: 74 }))).toBe('var(--amber)');
    expect(toneFor(med({ parFloor: 100, floor: 75 }))).toBe('var(--green)');
  });
});

describe('isUrgentLow', () => {
  it('flags a shelf at/below half its own Min, not just below Min', () => {
    // floorMin set explicitly here (30) — this test is about isUrgentLow()'s own "half of
    // whatever Min is" rule, independent of floorMinOf()'s default-fallback ratio.
    expect(isUrgentLow(med({ parFloor: 100, floorMin: 30, floor: 14 }))).toBe(true); // 14 <= 15 (half of 30)
    expect(isUrgentLow(med({ parFloor: 100, floorMin: 30, floor: 15 }))).toBe(true); // exactly half — urgent too, per this function's own doc comment ("at/below")
    expect(isUrgentLow(med({ parFloor: 100, floorMin: 30, floor: 16 }))).toBe(false); // just above half — below Min but not urgent yet
    expect(isUrgentLow(med({ parFloor: 100, floorMin: 30, floor: 29 }))).toBe(false); // below Min but not urgent
  });
});

describe('needsWarehouseRequest', () => {
  it('judges a substock-backed med by substock/parSub', () => {
    const m = med({ noSubstock: false, parSub: 100 });
    expect(needsWarehouseRequest(m, 99)).toBe(true);
    expect(needsWarehouseRequest(m, 100)).toBe(false);
  });

  it('judges a noSubstock med by floor/parFloor instead — it has no real substock number', () => {
    const m = med({ noSubstock: true, parFloor: 50, floor: 49 });
    expect(needsWarehouseRequest(m, 0)).toBe(true); // curSub irrelevant here — always 0 for these
    expect(needsWarehouseRequest(med({ noSubstock: true, parFloor: 50, floor: 50 }), 0)).toBe(false);
  });

  it('never flags a med currently on a stock hold, even when genuinely below par', () => {
    // Real-world request: "บริษัทยาไม่มาส่งยา...เลิกผลิต...คลังปิดช่วงปลาย/ต้นปีงบประมาณ" — a
    // held med is already known to be unrequestable; repeating the same unfulfillable ask on
    // every print run is noise, not help.
    const held = med({ noSubstock: false, parSub: 100, outOfStockSince: Date.now(), outOfStockReason: 'บริษัทเลิกผลิต' });
    expect(needsWarehouseRequest(held, 0)).toBe(false);
    // Without the hold, the exact same numbers WOULD qualify — proves the hold is what's
    // suppressing it, not some other field on this fixture.
    const notHeld = med({ noSubstock: false, parSub: 100 });
    expect(needsWarehouseRequest(notHeld, 0)).toBe(true);
  });
});

describe('isOnStockHold', () => {
  it('is true only once outOfStockSince is actually set', () => {
    expect(isOnStockHold(med())).toBe(false);
    expect(isOnStockHold(med({ outOfStockSince: Date.now(), outOfStockReason: 'จัดส่งล่าช้า' }))).toBe(true);
  });
});

describe('lastReconcileDateIso', () => {
  it('returns the ISO date of the most recent reconcile_hosxp tx, assuming txs are newest-first', () => {
    const txs = [
      { type: 'adjust', ts: new Date('2026-09-10T08:00:00').getTime() },
      { type: 'reconcile_hosxp', ts: new Date('2026-09-09T07:30:00').getTime() },
      { type: 'reconcile_hosxp', ts: new Date('2026-09-08T07:00:00').getTime() },
    ] as unknown as Parameters<typeof lastReconcileDateIso>[0];
    expect(lastReconcileDateIso(txs)).toBe('2026-09-09');
  });

  it('returns null when there is no reconcile_hosxp tx at all', () => {
    const txs = [{ type: 'adjust', ts: Date.now() }] as unknown as Parameters<typeof lastReconcileDateIso>[0];
    expect(lastReconcileDateIso(txs)).toBeNull();
  });

  const day = (iso: string) => new Date(iso + 'T10:00:00+07:00').getTime(); // Bangkok time, not the machine's
  it('ignores a reconcile that was undone (reversal row: positive qty + negative reportedQty) — falls back to the previous live one', () => {
    const txs = [
      { type: 'reconcile_hosxp', medId: 'a', qty: 5, reportedQty: -5, reason: 'ย้อนการตัดยอด HOSxP', coveredFrom: '2026-09-10', coveredTo: '2026-09-10', ts: day('2026-09-10') },
      { type: 'reconcile_hosxp', medId: 'a', qty: -5, coveredFrom: '2026-09-10', coveredTo: '2026-09-10', ts: day('2026-09-10') },
      { type: 'reconcile_hosxp', medId: 'a', qty: -3, coveredFrom: '2026-09-09', coveredTo: '2026-09-09', ts: day('2026-09-09') },
    ] as unknown as Parameters<typeof lastReconcileDateIso>[0];
    expect(lastReconcileDateIso(txs)).toBe('2026-09-09');
  });

  it('a re-import after the undo counts again', () => {
    const txs = [
      { type: 'reconcile_hosxp', medId: 'a', qty: -5, coveredFrom: '2026-09-10', coveredTo: '2026-09-10', ts: day('2026-09-10') + 2000 },
      { type: 'reconcile_hosxp', medId: 'a', qty: 5, reportedQty: -5, coveredFrom: '2026-09-10', coveredTo: '2026-09-10', ts: day('2026-09-10') + 1000 },
      { type: 'reconcile_hosxp', medId: 'a', qty: -5, coveredFrom: '2026-09-10', coveredTo: '2026-09-10', ts: day('2026-09-10') },
    ] as unknown as Parameters<typeof lastReconcileDateIso>[0];
    expect(lastReconcileDateIso(txs)).toBe('2026-09-10');
  });
});

describe('roundStep', () => {
  it('rounds up to a clean step depending on magnitude (step 1 below 100, 10 below 500, 100 above)', () => {
    expect(roundStep(7)).toBe(7); // under 100 -> step 1, i.e. unchanged
    expect(roundStep(101)).toBe(110); // 100-499 -> step 10
    expect(roundStep(501)).toBe(600); // 500+ -> step 100
    expect(roundStep(0)).toBe(1); // never collapses to a useless 0
  });
});

describe('suggestTransferQty', () => {
  it('never suggests more than what substock actually has available', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 5, loc: 'x' }] } as unknown as AppState;
    // Needs 75 to reach par (parFloor 100 - floor 25) but substock only has 5.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 100, floor: 25 }))).toBe(5);
  });

  it('suggests up to the full deficit, rounded UP to a clean step, when substock covers it', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 999, loc: 'x' }] } as unknown as AppState;
    // Deficit is 75 (parFloor 100 - floor 25); parFloor>=100 means step 10, and 75 rounds UP
    // to the next step (80) rather than down — intentional, so a transfer never falls short
    // of reaching par by staying at the un-rounded deficit.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 100, floor: 25 }))).toBe(80);
  });

  it('rounds a box-only med to the nearest whole multiple of packSize, not the generic magnitude step', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 999, loc: 'x' }] } as unknown as AppState;
    // Deficit is 75 (parFloor 100 - floor 25); packSize 30 means the generic 10-step is
    // overridden — 75 is exactly 2.5 boxes, a tie that rounds UP (JS Math.round's own tie-break)
    // to 90 (3 boxes of 30), never a fractional box.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 100, floor: 25, packSize: 30 }))).toBe(90);
  });

  // Real-world request (v3.121.0, first time): "พอคำนวนออกมาได้ 1 กล่องกับเศษนิดหน่อย ปัดเป็น 2
  // ทำให้ยาที่เติมเยอะเกินไป" → fixed to round-to-nearest. Reverted once (Max itself stopped being
  // box-rounded, so ceil-always seemed safe again) — then reverted BACK (this round, same
  // complaint verbatim): "ยาต้องเติม 101 เม็ด แต่ยา 1 กล่อง มี 100 เม็ด...ระบบแนะนำให้เติม 2 กล่อง
  // คือ 200 เม็ด...ไม่สมเหตุสมผล" — ceil-always overfills by nearly 100% any time the deficit lands
  // just over a box boundary, with or without a pre-rounded Max. Nearest-box is the accepted
  // tradeoff going forward: a fill can land slightly under Max when the deficit is under half a
  // box, in exchange for never nearly doubling a large box's worth of oversupply for a tiny
  // remainder. See suggestTransferQty's own doc comment for the full history.
  it('rounds a box-only med to the nearest whole box, even when that leaves floor slightly under Max', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 9999, loc: 'x' }] } as unknown as AppState;
    // Deficit is 1,050 (parFloor 1200 - floor 150); packSize 1,000 — nearest box is 1 (1,000),
    // not 2 (2,000) — floor after the fill (150+1000=1150) lands just under Max (1200), the
    // accepted tradeoff, rather than nearly double the real shortfall.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 1200, floor: 150, packSize: 1000 }))).toBe(1000);
  });

  // Matches the exact real-world report verbatim: a 1-unit remainder over a 100-unit box used to
  // suggest 2 boxes (200, nearly double what's actually needed) instead of 1 (100).
  it('matches the real-world report exactly: a deficit of 101 over a 100-unit box suggests 1 box, not 2', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 9999, loc: 'x' }] } as unknown as AppState;
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 101, floor: 0, packSize: 100 }))).toBe(100);
  });

  it('rounds a box-only med UP when the leftover is more than half a box', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 9999, loc: 'x' }] } as unknown as AppState;
    // Deficit is 1,900 (parFloor 2050 - floor 150); packSize 1,000 — nearest box is 2 (2,000),
    // since 1,900 is closer to 2,000 than to 1,000.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 2050, floor: 150, packSize: 1000 }))).toBe(2000);
  });

  it('never suggests 0 boxes for a box-only med with a real deficit smaller than half a box', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 9999, loc: 'x' }] } as unknown as AppState;
    // Deficit is 200 (parFloor 1000 - floor 800); packSize 1,000 — rounds to the nearest box
    // would naively be 0 boxes, but floor being under par always means at least 1 box is
    // genuinely worth moving.
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 1000, floor: 800, packSize: 1000 }))).toBe(1000);
  });

  it('caps a box-only med at what substock actually has, same as any other med', () => {
    const st = { lots: [{ id: 'l1', code: 'L1', medId: 'm1', lotNo: '1', exp: 0, qty: 40, loc: 'x' }] } as unknown as AppState;
    expect(suggestTransferQty(st, med({ id: 'm1', parFloor: 100, floor: 25, packSize: 30 }))).toBe(40);
  });
});

describe('packStep', () => {
  it('uses the med\'s packSize when set and greater than 1', () => {
    expect(packStep(med({ packSize: 50 }))).toBe(50);
  });

  it('ignores a packSize of 1 or 0 (not really a box requirement) and falls back to the generic magnitude step', () => {
    expect(packStep(med({ parFloor: 25, packSize: 1 }))).toBe(1);
    expect(packStep(med({ parFloor: 200, packSize: 0 }))).toBe(10);
  });

  it('falls back to the generic magnitude step (1/10/100) when packSize is unset', () => {
    expect(packStep(med({ parFloor: 25 }))).toBe(1);
    expect(packStep(med({ parFloor: 200 }))).toBe(10);
    expect(packStep(med({ parFloor: 600 }))).toBe(100);
  });
});

// Real-world request: "ในใบคุมสต็อก หรือใบหน้างาน ให้เขียนเป็นรูปแบบเช่น 1x60 แปลว่าเบิกยา 1 กล่อง
// กล่องละ 60 เม็ด"
describe('boxBreakdownLabel', () => {
  it('shows a clean whole-box quantity as "NxSIZE" with no remainder', () => {
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 120)).toBe('2x60');
  });

  it('appends the remainder when qty is not a clean multiple of the box size', () => {
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 65)).toBe('1x60 + 5 เม็ด');
  });

  it('shows a plain unit count (no "0xSIZE") when qty is under one full box', () => {
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 17)).toBe('17 เม็ด');
  });

  it('returns undefined for a med with no real box size', () => {
    expect(boxBreakdownLabel(med({ packSize: undefined }), 65)).toBeUndefined();
    expect(boxBreakdownLabel(med({ packSize: 1 }), 65)).toBeUndefined();
  });

  it('returns undefined for a non-positive qty', () => {
    expect(boxBreakdownLabel(med({ packSize: 60 }), 0)).toBeUndefined();
  });

  it('drops the spaces/unit word in compact mode, for a narrow on-screen field', () => {
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 65, true)).toBe('1x60+5');
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 120, true)).toBe('2x60');
    expect(boxBreakdownLabel(med({ packSize: 60, unit: 'เม็ด' }), 17, true)).toBe('17');
  });
});

describe('suggestPar', () => {
  it('refuses to suggest anything without a real usage rate (would otherwise floor to a bogus 1)', () => {
    expect(suggestPar(med({ used30: 0 }), 3, 21)).toBeNull();
  });

  it('scales floor/sub par by cover days and volatility', () => {
    // daily = 30 / WEEKDAYS_PER_30_DAYS ≈ 1.504 — not the naive used30/30 = 1 (see dailyUsageRate()).
    const daily = 30 / WEEKDAYS_PER_30_DAYS;
    // Bug fix (real-world report, METFORMIN - PL 500 mg.): sub par converts `daily` back to a
    // true calendar-day average (dailyCal) before scaling by subCoverDays — see suggestPar()'s
    // own comment on avgSub. For this fixture (no usedPrev30) that's just used30/30.
    const dailyCal = 30 / 30;
    const out = suggestPar(med({ used30: 30, volatility: 1 }), 3, 21);
    expect(out).toEqual({ floor: roundStep(daily * 3), sub: roundStep(dailyCal * 21), min: roundStep(daily * (3 / 2)) });
  });

  it('sizes a no-substock med\'s floor par off subCoverDays, not floorCoverDays — it has no substock buffer to absorb the wait for the next central-warehouse refill', () => {
    const daily = 30 / WEEKDAYS_PER_30_DAYS;
    const dailyCal = 30 / 30;
    const withSubstock = suggestPar(med({ used30: 30, volatility: 1, noSubstock: false }), 3, 21);
    const noSubstock = suggestPar(med({ used30: 30, volatility: 1, noSubstock: true }), 3, 21);
    expect(withSubstock).toEqual({ floor: roundStep(daily * 3), sub: roundStep(dailyCal * 21), min: roundStep(daily * (3 / 2)) });
    // A shelf with no substock carries a 21 CALENDAR-day cover, so it is sized on the calendar-day rate like the substock par (a 21-day span can never use more than
    // 21/30 of a 30-day total — the weekday rate × 21 gave 105% of a whole month). The shelf's Max therefore equals what a substock par would be for the same cover.
    expect(noSubstock).toEqual({ floor: roundStep(dailyCal * 21), sub: roundStep(dailyCal * 21), min: roundStep(dailyCal * (21 / 2)) });
    expect(noSubstock!.floor).toBeLessThan(roundStep(daily * 21));
  });

  // Regression for a real request: "การใช้ยาแต่ละวันในคลินิกที่แตกต่างกัน ยาที่ใช้ในแต่ละวันก็จะ
  // ต่างกัน...การคำนวณ min max และ par ต้องมีความแม่นยำมากๆ" — see Med.weekdayPeakFactor's own doc
  // comment. Must apply to floor par (daily refill, must survive the real busiest day) but NEVER
  // to substock par (its much longer ~2-week cycle already absorbs a single weekday's spike).
  it('scales ONLY floor par (never substock par) by weekdayPeakFactor when a real weekday pattern was detected', () => {
    const daily = 30 / WEEKDAYS_PER_30_DAYS;
    const dailyCal = 30 / 30;
    const flat = suggestPar(med({ used30: 30, volatility: 1 }), 3, 21);
    const withPattern = suggestPar(med({ used30: 30, volatility: 1, weekdayPeakFactor: 2 }), 3, 21);
    // the busiest weekday counts ONCE per cover window: 3 days → 1 + (2 − 1)/3, Min's 1.5-day window → 1 + (2 − 1)/1.5
    expect(withPattern).toEqual({ floor: roundStep(daily * 3 * (1 + 1 / 3)), sub: roundStep(dailyCal * 21), min: roundStep(daily * (3 / 2) * (1 + 1 / 1.5)) });
    expect(withPattern!.sub).toBe(flat!.sub); // substock par completely unaffected
    expect(withPattern!.floor).toBeGreaterThan(flat!.floor); // floor par scaled up
  });

  it('defaults weekdayPeakFactor to 1 (no change at all) for a med analyzeWeekdayUsage hasn\'t run for yet', () => {
    const daily = 30 / WEEKDAYS_PER_30_DAYS;
    const dailyCal = 30 / 30;
    const out = suggestPar(med({ used30: 30, volatility: 1 }), 3, 21);
    expect(out).toEqual({ floor: roundStep(daily * 3), sub: roundStep(dailyCal * 21), min: roundStep(daily * (3 / 2)) });
  });

  // Real-world request (this round): "การโชว์แสดง min max par ให้โชว์ตัวเลขจริงๆที่คำนวนได้จริง แต่
  // หลักการเติมยา...จะต้องเติมเป็นกล่องอยู่แล้ว ดังนั้นตอนคำนวนการเติมยา ก็ให้คำนวนเป็นกล่องแล้วยาถึง
  // max พอดี หรือเกิน max ได้ตามความเหมาะสม" — this used to round the suggested par ITSELF up to a
  // whole box (an earlier fix this replaces — see suggestPar()'s own comment); the user now wants
  // the displayed/stored Min/Max/par to be the real, un-box-rounded calculated numbers, with the
  // box-rounding moved entirely to suggestTransferQty()/the actual fill, so a med's own packSize
  // must leave its suggested par completely unaffected — identical to a med with no packSize at all.
  it('never box-rounds the suggested par, even for a med with a real packSize — identical to the same med with no packSize', () => {
    const boxed = suggestPar(med({ used30: 30, volatility: 1, packSize: 1000 }), 3, 21);
    const noPackSize = suggestPar(med({ used30: 30, volatility: 1 }), 3, 21);
    expect(boxed).toEqual(noPackSize);
    const daily = 30 / WEEKDAYS_PER_30_DAYS;
    const dailyCal = 30 / 30;
    expect(noPackSize).toEqual({ floor: roundStep(daily * 3), sub: roundStep(dailyCal * 21), min: roundStep(daily * (3 / 2)) });
  });

  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" item 1 — Min used to
  // only ever be a flat 50%-of-Max fallback (floorMinOf(), unrelated to this drug's own real usage
  // rate) or a hand-typed guess, with no data-driven suggestion at all.
  describe('suggested `min` (item 1 — data-driven reorder point)', () => {
    it('sizes min off the SAME real usage rate as floor, over half the days-of-cover floor represents', () => {
      const daily = 30 / WEEKDAYS_PER_30_DAYS;
      const out = suggestPar(med({ used30: 30, volatility: 1 }), 10, 21);
      expect(out!.min).toBe(roundStep(daily * (10 / 2)));
      expect(out!.min).toBeLessThan(out!.floor);
      expect(out!.min).toBeGreaterThan(0);
    });

    it('never lands at or above the suggested floor, even when rounding would otherwise coincide', () => {
      // A very low-use med: both the half-days min and the full floor round UP to the same
      // minimum step (1), which would otherwise make min === floor (a useless reorder point
      // that triggers the instant the shelf isn't 100% full).
      // For a Max of 1 there is no "below half": Min 1 = flag when the shelf is EMPTY. Min 0 would be an explicit "never flag low" (the bug this replaced).
      const out = suggestPar(med({ used30: 1, volatility: 1 }), 3, 21);
      expect(out!.floor).toBe(1);
      expect(out!.min).toBe(1);
      const bigger = suggestPar(med({ used30: 60, volatility: 1 }), 3, 21);
      expect(bigger!.floor).toBeGreaterThan(1);
      expect(bigger!.min).toBeLessThan(bigger!.floor);
    });

    it('never suggests Min 0 (an explicit "never flag low") for any Max ≥ 1', () => {
      for (const used30 of [1, 2, 3, 5, 9, 20, 150, 4000]) for (const had of [false, true]) {
        const o = suggestPar(med({ used30, volatility: 1, had }), 3, 21)!;
        expect(o.min).toBeGreaterThanOrEqual(1);
      }
    });

    it('scales min by weekdayPeakFactor too, same one-peak-day rule as floor', () => {
      const daily = 30 / WEEKDAYS_PER_30_DAYS;
      const withPattern = suggestPar(med({ used30: 30, volatility: 1, weekdayPeakFactor: 2 }), 3, 21);
      expect(withPattern!.min).toBe(roundStep(daily * (3 / 2) * (1 + 1 / 1.5)));
    });
  });

  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" item 4 — a HIGH ALERT
  // drug (Med.had) gets extra floor-par margin automatically, reusing a signal the system already
  // tracks (printed labels, the TransferScreen "High alert" filter) instead of leaving its real
  // criticality entirely up to whatever volatility number someone happened to type in by hand.
  describe('HIGH ALERT (Med.had) floor-par margin (item 4)', () => {
    it('gives a HAD drug a larger suggested floor par than an otherwise-identical non-HAD drug', () => {
      const normal = suggestPar(med({ used30: 30, volatility: 1, had: false }), 3, 21);
      const hadDrug = suggestPar(med({ used30: 30, volatility: 1, had: true }), 3, 21);
      expect(hadDrug!.floor).toBeGreaterThan(normal!.floor);
    });

    it('never applies the HAD margin to substock par — its longer cycle already carries enough slack', () => {
      const normal = suggestPar(med({ used30: 30, volatility: 1, had: false }), 3, 21);
      const hadDrug = suggestPar(med({ used30: 30, volatility: 1, had: true }), 3, 21);
      expect(hadDrug!.sub).toBe(normal!.sub);
    });
  });

  // Real-world request: "วิเคราะห์ Min Max...ให้เหมาะกับการใช้งานหน้างานจริง" item 3 — a single
  // month's usage swing used to fully drive the suggested par the moment it's read, with only the
  // separate usageAnomalies() ≥40%-swing flag (easy to miss on a bulk apply) as any warning.
  describe('blended used30/usedPrev30 rate (item 3 — damping a one-off monthly swing)', () => {
    it('blends 70/30 (recent-weighted) toward the suggested par when a real prior-month baseline exists', () => {
      // used30 alone would suggest a much bigger jump than the blended 70/30 figure does.
      const spiked = suggestPar(med({ used30: 1000, usedPrev30: 100, volatility: 1 }), 3, 21);
      const blendedDaily = (1000 * 0.7 + 100 * 0.3) / WEEKDAYS_PER_30_DAYS;
      const naiveDaily = 1000 / WEEKDAYS_PER_30_DAYS;
      expect(spiked!.floor).toBe(roundStep(blendedDaily * 3));
      expect(spiked!.floor).toBeLessThan(roundStep(naiveDaily * 3));
    });

    it('falls back to used30 alone when there is no real prior-month baseline yet', () => {
      const daily = 30 / WEEKDAYS_PER_30_DAYS;
      const noBaseline = suggestPar(med({ used30: 30, usedPrev30: 0, volatility: 1 }), 3, 21);
      expect(noBaseline!.floor).toBe(roundStep(daily * 3));
    });
  });

  // Real-world request: "ยาบางตัว min max par ไม่เหมาะสมกับยาตัวนั่นเนื่องจากบางที่จำนวนยาในการใช้
  // 1 ครั้ง เยอะกว่าค่า min max ปัจจุบันอย่างมาก ยกตัวอย่างนะครับ เช่นยา phenytoin 100 mg 3x1 hs
  // ก่อนนอน สั่งยาจำนวน 3 เดือนใน 1 เคส ใช้ยาจำนวน 270 เม็ด...ดังนั้นยาก็ต้องเบิกฉุกเฉินหน้างานจริง"
  // — a smoothed 30-day average (every multiplier above, weekdayPeakFactor/had included) can
  // never protect against an infrequent single-day burst large enough to barely move that
  // average at all. Med.peakDayQty (written by analyzeWeekdayUsage(), see its own doc comment)
  // is the real worst single calendar day on record — this is the actual fix for the reported
  // case: Max/sub par can never size BELOW it, regardless of how small the smoothed daily rate
  // alone would have suggested.
  describe('peakDayQty clamp (a real one-off large-case burst, e.g. a 3-month phenytoin refill)', () => {
    it('clamps floor par up to peakDayQty when the average-based number would leave it far short', () => {
      // A low, steady daily rate (the phenytoin case: 10/day most of the time) whose averaged
      // floor par would be tiny compared to the real 270-tablet burst actually seen once.
      const out = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 270 }), 3, 21);
      const averageBasedFloor = roundStep((10 / WEEKDAYS_PER_30_DAYS) * 3);
      expect(averageBasedFloor).toBeLessThan(270); // proves the average alone WOULD have undersized it
      expect(out!.floor).toBe(roundStep(270));
    });

    it('clamps substock par up to peakDayQty too — it has to be able to refill the floor after that same burst', () => {
      const out = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 270 }), 3, 21);
      expect(out!.sub).toBe(roundStep(270));
    });

    it('never lowers floor/sub below what the average-based number already suggests on its own', () => {
      // A genuinely busy drug whose smoothed average already exceeds a modest historical peak —
      // the clamp is a floor, never a ceiling that could shrink an otherwise-larger par.
      const daily = 1000 / WEEKDAYS_PER_30_DAYS;
      const out = suggestPar(med({ used30: 1000, volatility: 1, peakDayQty: 5 }), 3, 21);
      expect(out!.floor).toBe(roundStep(daily * 3));
      expect(out!.floor).toBeGreaterThan(5);
    });

    it('leaves floor/sub completely unaffected for a med analyzeWeekdayUsage hasn\'t found a peak for yet', () => {
      const withPeak = suggestPar(med({ used30: 10, volatility: 1 }), 3, 21);
      const noPeakField = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: undefined }), 3, 21);
      expect(withPeak).toEqual(noPeakField);
    });

    // Real-world report (follow-up): METFORMIN - PL 500 mg. — a single 11,514-unit day against
    // every other real day under 700 drove Max/Min to roundStep(11514)/roundStep(11514/2)
    // (11,600/5,800), completely swamping the admin's intended 4-day shelf coverage. Fix:
    // suggestPar() now clamps off peakDayP90Qty (the 90th percentile of real per-day history —
    // see percentile()'s own tests below) instead of the raw single-day peakDayQty, whenever
    // analyzeWeekdayUsage() has computed one.
    describe('peakDayP90Qty fallback precedence (bug fix — METFORMIN - PL 500 mg. single-outlier-day report)', () => {
      it('clamps off peakDayP90Qty, not the raw peakDayQty, when both are present', () => {
        const out = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 11514, peakDayP90Qty: 600 }), 4, 21);
        expect(out!.floor).toBe(roundStep(600));
        expect(out!.floor).toBeLessThan(roundStep(11514));
      });

      it('falls back to the raw peakDayQty when peakDayP90Qty has not been computed yet (self-healing transition)', () => {
        const withP90 = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 270, peakDayP90Qty: 270 }), 3, 21);
        const noP90Yet = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 270, peakDayP90Qty: undefined }), 3, 21);
        expect(noP90Yet).toEqual(withP90);
      });

      it('a peakDayP90Qty of 0 (every real day was 0 except the recorded peak) clamps to no extra floor at all', () => {
        // Bug fix (follow-up — daily-rate capping below): with no real "normal" day at all
        // within the peak window (p90 = 0), the averaged daily rate itself is now ALSO capped
        // at 0 (see suggestPar()'s own comment on capping `daily` at peakDayP90Qty) — there's
        // no evidenced normal demand to size an average off of, same as the peak clamp itself
        // correctly contributing nothing here. roundStep's own "never actually 0" floor is all
        // that's left, on both sides.
        const out = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 11514, peakDayP90Qty: 0 }), 3, 21);
        expect(out!.floor).toBe(1);
      });
    });

    // Real-world report (SECOND follow-up, same drug — METFORMIN - PL 500 mg.): the p90 clamp
    // above only protects the PEAK-day component of Max (peakFloor). A user reported Max back
    // at ~11,900 even though the med's own p90 figure (SettingsScreen's peak-day panel) was
    // correctly low — proving the AVERAGED-rate component (avgFloor, driven by used30/
    // usedPrev30 — raw 30/60-day SUMS with no outlier protection of their own) was still
    // getting inflated by the same huge one-off dispense, whenever it also happened to land
    // within that shorter 30-60 day window, completely independent of the peak-clamp fix.
    describe('daily-rate capping at peakDayP90Qty (bug fix — METFORMIN - PL 500 mg., second report: the AVERAGE component was still contaminated)', () => {
      it('caps the averaged daily rate at peakDayP90Qty when the raw rate would exceed it', () => {
        // used30 contaminated by the same outlier landing within the last 30 days — raw daily
        // rate works out far above any real "normal busy day" (peakDayP90Qty).
        const contaminated = suggestPar(med({ used30: 19714, volatility: 1, peakDayQty: 11514, peakDayP90Qty: 650 }), 4, 21);
        const clean = suggestPar(med({ used30: 19714, volatility: 1, peakDayQty: 650, peakDayP90Qty: 650 }), 4, 21);
        // Both cases cap to the exact same, reasonable Max — the contamination is fully removed.
        expect(contaminated).toEqual(clean);
        expect(contaminated!.floor).toBe(roundStep(650 * 4));
      });

      it('never caps the average below the real p90 ceiling when the raw daily rate is already under it', () => {
        // daily (~501/day) sits comfortably under peakDayP90Qty (600) — nothing to cap. Picked
        // small enough that peakFloor itself (roundStep(600)=600) doesn't dominate Max via the
        // separate pre-existing peak clamp, isolating this test to the capping logic alone.
        const daily = 10000 / WEEKDAYS_PER_30_DAYS;
        const out = suggestPar(med({ used30: 10000, volatility: 1, peakDayP90Qty: 600 }), 4, 21);
        expect(out!.floor).toBe(roundStep(daily * 4));
        expect(out!.floor).toBeGreaterThan(roundStep(600)); // avgFloor, not peakFloor, is what drove it
      });

      it('leaves the daily rate completely uncapped for a med with no peakDayP90Qty computed yet', () => {
        const withCap = suggestPar(med({ used30: 300, volatility: 1 }), 3, 21);
        const noCapField = suggestPar(med({ used30: 300, volatility: 1, peakDayP90Qty: undefined }), 3, 21);
        expect(withCap).toEqual(noCapField);
      });
    });
  });
});

// Real-world report (METFORMIN - PL 500 mg., THIRD follow-up): "par substock ดูเยอะเกินความจำเป็น
// มั้ยครับ อัตราการใช้เฉลี่ย 994.9เม็ด/วัน ถ้า25วัน ก็ 24872.5 เองครับ รู้สึกว่าเลขไม่สมเหตุสมผลครับ" —
// confirmed the live suggested sub par (not a stale stored one) really did land near 2.3x that
// naive calendar estimate. Root cause: avgSub multiplied the WEEKDAY-only daily rate by a
// CALENDAR day count (see suggestPar()'s own comment on dailyCalendar) — about a 1.5x overcount
// on its own, on top of whatever real volatility/stockout-boost signals also applied.
describe('suggestPar — substock par converts the weekday-only rate back to calendar-day average (bug fix — METFORMIN - PL 500 mg., THIRD follow-up)', () => {
  it('sizes sub off the real calendar-day average, noticeably lower than the weekday-only rate would give', () => {
    const out = suggestPar(med({ used30: 19850, volatility: 1 }), 4, 28);
    const oldFormulaSub = roundStep((19850 / WEEKDAYS_PER_30_DAYS) * 28); // what avgSub used to compute
    const dailyCal = 19850 / 30;
    expect(out!.sub).toBe(roundStep(dailyCal * 28));
    expect(out!.sub).toBeLessThan(oldFormulaSub);
  });

  it('leaves floor par on the weekday-only rate, unchanged — only sub converts to calendar', () => {
    const out = suggestPar(med({ used30: 19850, volatility: 1 }), 4, 28);
    const daily = 19850 / WEEKDAYS_PER_30_DAYS;
    expect(out!.floor).toBe(roundStep(daily * 4));
  });
});

describe('percentile — nearest-rank 90th percentile (METFORMIN - PL 500 mg. single-outlier-day fix)', () => {
  it('returns 0 for an empty sample', () => {
    expect(percentile([], 0.9)).toBe(0);
  });

  it('returns the single value for a sample of one, regardless of p', () => {
    expect(percentile([42], 0.9)).toBe(42);
    expect(percentile([42], 0.1)).toBe(42);
  });

  it('always returns a value that actually occurred in the sample (no interpolation)', () => {
    const values = [10, 20, 30, 999];
    const p90 = percentile(values, 0.9);
    expect(values).toContain(p90);
  });

  it('excludes a single extreme outlier out of ~20 normal days, matching the real METFORMIN report', () => {
    // 24 real days at 100-650 units plus one 11,514-unit outlier day — same shape as the
    // reported case (peakDayQty 11514 vs. every other real day under 700).
    const normalDays = [100, 150, 200, 220, 250, 280, 300, 320, 350, 380, 400, 420, 450, 470, 500, 520, 540, 560, 580, 600, 610, 630, 640, 650];
    const p90 = percentile([...normalDays, 11514], 0.9);
    expect(p90).toBeLessThan(700); // the outlier never leaks into the result
    expect(normalDays).toContain(p90);
  });

  it('nearest-rank: p=0.9 over 10 sorted values picks the 9th-ranked (index 8)', () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(values, 0.9)).toBe(9);
  });

  it('is order-independent — unsorted input gives the same result as pre-sorted input', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const shuffled = [7, 2, 9, 4, 10, 1, 6, 3, 8, 5];
    expect(percentile(shuffled, 0.9)).toBe(percentile(sorted, 0.9));
  });

  it('p=1 returns the maximum; p=0 returns the minimum', () => {
    const values = [5, 1, 9, 3, 7];
    expect(percentile(values, 1)).toBe(9);
    expect(percentile(values, 0)).toBe(1);
  });
});

describe('roundStep — box-aware rounding', () => {
  it('rounds up to the nearest whole box when packSize is given', () => {
    expect(roundStep(40, 1000)).toBe(1000);
    expect(roundStep(1001, 1000)).toBe(2000);
    // Same "never actually returns 0" contract as the generic step — see suggestPar()'s own
    // "ห้ามแนะนำ par" guard for why a zero input is never meant to reach this function for real.
    expect(roundStep(0, 1000)).toBe(1000);
  });

  it('falls back to the generic magnitude step when packSize is absent or <= 1', () => {
    expect(roundStep(40)).toBe(40);
    expect(roundStep(40, 1)).toBe(40);
    expect(roundStep(640)).toBe(700);
  });
});

// Real-world request (follow-up): "ให้มีการคำนวนที่แม่นยำ คาดการณ์ได้ดีที่สุด เพื่อไม่ให้ต้องเบิกยา
// ฉุกเฉินจากคลังบ่อย และจำนวนยาที่เบิกจากคลังมีจำนวนตามความเหมาะสม...ไม่น้อยเกินไป" — the 4-part
// accuracy improvement: (1) a data-driven volatility floor from usageCv instead of trusting a
// manual guess alone, (2) real ground-truth stockout feedback, (3) a lumpy/intermittent-demand
// fix for Min, (4) a real observed lead-time floor for substock cover days.
describe('clampVolatility', () => {
  it('clamps into [1, 3], rounded to 2 decimals', () => {
    expect(clampVolatility(0.5)).toBe(1);
    expect(clampVolatility(1.234)).toBe(1.23);
    expect(clampVolatility(5)).toBe(3);
  });

  it('falls back to 1 for a non-finite or non-positive input', () => {
    expect(clampVolatility(0)).toBe(1);
    expect(clampVolatility(-2)).toBe(1);
    expect(clampVolatility(NaN)).toBe(1);
    expect(clampVolatility(Infinity)).toBe(1);
  });
});

describe('coefficientOfVariation', () => {
  it('returns 0 for fewer than 2 values', () => {
    expect(coefficientOfVariation([])).toBe(0);
    expect(coefficientOfVariation([100])).toBe(0);
  });

  it('returns 0 for a perfectly flat series (no real variance)', () => {
    expect(coefficientOfVariation([50, 50, 50, 50])).toBe(0);
  });

  it('computes stdev/mean for a genuinely variable series', () => {
    // mean = 100, population variance = (50^2 × 4)/4 = 2500, stdev = sqrt(2500) = 50, cv = 0.5
    const values = [50, 150, 50, 150];
    expect(coefficientOfVariation(values)).toBeCloseTo(0.5, 5);
  });

  it('returns 0 rather than dividing by zero when every value is 0', () => {
    expect(coefficientOfVariation([0, 0, 0])).toBe(0);
  });
});

describe('effectiveSubCoverDays', () => {
  it('takes whichever of parSubCoverDays or effectiveLeadTimeDays is higher', () => {
    expect(effectiveSubCoverDays(28, 35)).toBe(35);
    expect(effectiveSubCoverDays(28, 10)).toBe(28);
  });

  it('falls back to parSubCoverDays alone when effectiveLeadTimeDays is null/undefined', () => {
    expect(effectiveSubCoverDays(28, null)).toBe(28);
    expect(effectiveSubCoverDays(28, undefined)).toBe(28);
  });
});

describe('suggestPar — usageCv volatility floor (bug fix — real-data-driven margin replacing a manual guess alone)', () => {
  it('raises Max when usageCv implies more real variability than the admin typed volatility', () => {
    const daily = 300 / WEEKDAYS_PER_30_DAYS;
    const base = suggestPar(med({ used30: 300, volatility: 1 }), 3, 21);
    // usageCv of 1.0 maps to clampVolatility(1 + 1) = 2 — double the admin's typed 1.0; the SHELF only takes up to x1.5 of it (SHELF_AUTO_VOLATILITY_CAP).
    const withCv = suggestPar(med({ used30: 300, volatility: 1, usageCv: 1 }), 3, 21);
    expect(base!.floor).toBe(roundStep(daily * 3 * 1));
    expect(withCv!.floor).toBe(roundStep(daily * 3 * 1.5));
    expect(withCv!.floor).toBeGreaterThan(base!.floor);
  });

  it('never lets usageCv shrink Max below what the admin\'s own higher typed volatility already gives', () => {
    const daily = 300 / WEEKDAYS_PER_30_DAYS;
    // Admin explicitly set 2.5 for a known future risk; usageCv (1+0.1=1.1) would suggest less.
    const out = suggestPar(med({ used30: 300, volatility: 2.5, usageCv: 0.1 }), 3, 21);
    expect(out!.floor).toBe(roundStep(daily * 3 * 2.5));
  });

  it('leaves Max unaffected for a med with no usageCv computed yet', () => {
    const withCv = suggestPar(med({ used30: 300, volatility: 1, usageCv: undefined }), 3, 21);
    const noCv = suggestPar(med({ used30: 300, volatility: 1 }), 3, 21);
    expect(withCv).toEqual(noCv);
  });
});

// Real-world request (follow-up): "ไม่ให้ต้องเบิกยาฉุกเฉินจากคลังบ่อย" — recentStockoutDays30 is
// real ground truth (this drug's floor stock actually ran dry for real), not a forecast; see its
// own doc comment (types.ts) and suggestPar()'s own comment for the exact threshold/factor.
describe('suggestPar — recentStockoutDays30 ground-truth feedback boost', () => {
  it('boosts both floor and sub once the real recurring-stockout threshold (3 days) is met', () => {
    const daily = 300 / WEEKDAYS_PER_30_DAYS;
    const dailyCal = 300 / 30;
    const base = suggestPar(med({ used30: 300, volatility: 1 }), 3, 21);
    const boosted = suggestPar(med({ used30: 300, volatility: 1, recentStockoutDays30: 3 }), 3, 21);
    expect(boosted!.floor).toBe(roundStep(daily * 3 * 1 * 1.3));
    expect(boosted!.sub).toBe(roundStep(dailyCal * 21 * 1 * 1.3));
    expect(boosted!.floor).toBeGreaterThan(base!.floor);
    expect(boosted!.sub).toBeGreaterThan(base!.sub);
  });

  it('also lifts Min (the reorder trigger), still strictly below Max', () => {
    const base = suggestPar(med({ used30: 3000, volatility: 1 }), 4, 28)!;
    const boosted = suggestPar(med({ used30: 3000, volatility: 1, recentStockoutDays30: 4 }), 4, 28)!;
    expect(boosted.min).toBeGreaterThan(base.min);
    expect(boosted.min).toBeLessThan(boosted.floor);
  });

  it('does not boost below the threshold (1-2 real stockout days)', () => {
    const base = suggestPar(med({ used30: 300, volatility: 1 }), 3, 21);
    const notYet = suggestPar(med({ used30: 300, volatility: 1, recentStockoutDays30: 2 }), 3, 21);
    expect(notYet).toEqual(base);
  });
});

// Real-world request (follow-up): "ช่วมผมจัดการออกมาให้ดูดีและถูกต้องที่สุด" (originally re: p90, same
// principle extended here) — a drug whose Max comes from the PEAK clamp (lumpy/intermittent
// demand — e.g. the METFORMIN/phenytoin cases) must not get a Min sized off the tiny averaged
// rate, which would trigger a reorder far too late for exactly that drug.
describe('suggestPar — lumpy/intermittent-demand Min fix (peak-driven Max sizes Min off itself, not the averaged rate)', () => {
  it('sizes Min off half the peak-driven Max for a lumpy-demand drug, not the tiny averaged rawMin', () => {
    // Low steady baseline (phenytoin-like: 10/day) with a real one-off burst far above it.
    const out = suggestPar(med({ used30: 10, volatility: 1, peakDayQty: 270 }), 3, 21);
    expect(out!.floor).toBe(roundStep(270)); // peak-driven
    expect(out!.min).toBe(halfOfMaxRounded(out!.floor));
    // Proves the OLD averaged-rate-based rawMin would have been far smaller (the bug this fixes).
    const oldRawMin = roundStep((10 / WEEKDAYS_PER_30_DAYS) * (3 / 2));
    expect(out!.min).toBeGreaterThan(oldRawMin);
  });

  it('leaves Min exactly as before for a regular-demand drug (peak never exceeds the average)', () => {
    const daily = 1000 / WEEKDAYS_PER_30_DAYS;
    const out = suggestPar(med({ used30: 1000, volatility: 1, peakDayQty: 5 }), 3, 21);
    const rawMin = roundStep(daily * (3 / 2));
    expect(out!.min).toBe(rawMin); // unaffected — identical to the pre-fix formula
  });
});

describe('matchHosxpMed — same drug, different characters/order (signature tier)', () => {
  const meds = [
    med({ id: 'a', name: 'amlodipine 5 mg เม็ด' }),
    med({ id: 'b', name: 'Insulin NPH 100 IU/ml Vial' }),
    med({ id: 'c', name: 'Vitamin B12 500 mcg เม็ด' }),
    med({ id: 'd', name: 'LOSARTAN 50 mg + HCTZ 12.5 mg เม็ด' }),
    med({ id: 'e', name: 'Ceftriaxone 1 g Vial' }),
    med({ id: 'f', name: 'Ceftriaxone 1 g Amphule' }),
  ];
  const k = (n: string) => matchHosxpMed(meds, n);
  it('word order, case, punctuation and spacing never matter', () => {
    expect(k('5 mg. AMLODIPINE เม็ด')).toEqual({ kind: 'exact', medId: 'a' });
    expect(k('เม็ด Amlodipine, 5-mg')).toEqual({ kind: 'exact', medId: 'a' });
    expect(k('NPH Insulin Vial 100 IU/ml.')).toEqual({ kind: 'exact', medId: 'b' });
    expect(k('Amlodipine  5MG  TAB')).toEqual({ kind: 'exact', medId: 'a' });
    expect(k('amlodipine 5 มก เม็ด')).toEqual({ kind: 'exact', medId: 'a' });
  });
  it('a different strength or unit is never the same drug', () => {
    expect(k('amlodipine 10 mg เม็ด').kind).not.toBe('exact');
    expect(k('Vitamin B12 500 mg เม็ด').kind).not.toBe('exact'); // mcg vs mg
  });
  it('a combination product is never reordered into a match', () => {
    expect(k('LOSARTAN 12.5 mg + HCTZ 50 mg เม็ด').kind).not.toBe('exact');
  });
  it('different containers are not auto-merged (vial vs amphule exist separately)', () => {
    expect(k('Ceftriaxone 1 g Vial')).toEqual({ kind: 'exact', medId: 'e' });
    expect(k('1 g Ceftriaxone Amphule')).toEqual({ kind: 'exact', medId: 'f' });
    expect(k('Ceftriaxone 1 g').kind).not.toBe('exact');
  });
});

describe('matchHosxpMed — punctuation tolerance', () => {
  const meds = [
    med({ id: 'a', name: '10 mg. AMLODIPINE 10 mg. เม็ด' }),
    med({ id: 'b', name: '(HAD) ADREnaline - PL 1 mg./ml. Amphule (1 ml.)' }),
    med({ id: 'c', name: 'Enalapril 5 mg เม็ด' }),
    med({ id: 'd', name: 'Enalapril 2.5 mg เม็ด' }),
  ];
  it('matches "mg." in the app name against "mg" built from the file columns (exact)', () => {
    expect(matchHosxpMed(meds, '10 mg. AMLODIPINE 10 mg เม็ด')).toEqual({ kind: 'exact', medId: 'a' });
  });
  it('tolerates stray periods and bracket/slash spacing', () => {
    expect(matchHosxpMed(meds, '(HAD) ADREnaline - PL 1 mg/ml Amphule ( 1 ml )')).toEqual({ kind: 'exact', medId: 'b' });
  });
  it('keeps decimal points significant (2.5 is not 25)', () => {
    expect(matchHosxpMed(meds, 'Enalapril 2.5 mg เม็ด')).toEqual({ kind: 'exact', medId: 'd' });
    expect(matchHosxpMed(meds, 'Enalapril 25 mg เม็ด')).toEqual({ kind: 'none' });
  });
});

describe('matchHosxpMed', () => {
  const meds = [
    med({ id: '1', name: 'Amoxicillin 250 mg' }),
    med({ id: '2', name: 'Amoxicillin 500 mg' }),
    med({ id: '3', name: 'Paracetamol 500 mg' }),
    med({ id: '4', name: 'Paracetamol 500 mg', ward: 'ipd' }), // OPD/IPD name twin
    med({ id: '5', name: 'Inactive Drug', active: false }),
  ];

  it('exact case-insensitive match resolves directly', () => {
    expect(matchHosxpMed(meds, 'paracetamol 500 mg')).toEqual({ kind: 'ambiguous', candidateIds: ['3', '4'] });
    expect(matchHosxpMed(meds, 'amoxicillin 250 mg')).toEqual({ kind: 'exact', medId: '1' });
  });

  it('a substring match with exactly one candidate resolves fuzzy', () => {
    expect(matchHosxpMed(meds, 'Amoxicillin 250')).toEqual({ kind: 'fuzzy', medId: '1' });
  });

  it('a substring match with multiple candidates is ambiguous, never guessed', () => {
    expect(matchHosxpMed(meds, 'Amoxicillin')).toEqual({ kind: 'ambiguous', candidateIds: ['1', '2'] });
  });

  it('never matches an inactive/discontinued drug', () => {
    expect(matchHosxpMed(meds, 'Inactive Drug')).toEqual({ kind: 'none' });
  });

  it('empty input is never a match', () => {
    expect(matchHosxpMed(meds, '   ')).toEqual({ kind: 'none' });
  });

  // Real-world request: "อยากให้มีระบบตรวจชื่อยาจากใบ hosxp และชื่อยาจากแอพที่แม่นยำมากกว่านี้" —
  // normalizeMedName() (selectors.ts, not exported — exercised only through matchHosxpMed here)
  // closes real formatting-only gaps a pasted Excel cell or a different export tool can
  // introduce, without ever fuzzy-matching two actually-different drugs together.
  it('normalizes doubled/odd whitespace from a pasted cell before comparing', () => {
    expect(matchHosxpMed(meds, '  Amoxicillin   250  mg ')).toEqual({ kind: 'exact', medId: '1' });
  });

  it('normalizes a full-width parenthesis/comma (a common Thai hospital export artifact)', () => {
    const withParens = [med({ id: '6', name: 'Insulin (Novorapid) 100u', used30: 1 })];
    expect(matchHosxpMed(withParens, 'Insulin （Novorapid） 100u')).toEqual({ kind: 'exact', medId: '6' });
  });

  it('normalizes a Thai-digit dosage number to its Arabic equivalent', () => {
    const thaiDigit = [med({ id: '7', name: 'Paracetamol ๕๐๐mg', used30: 1 })];
    expect(matchHosxpMed(thaiDigit, 'Paracetamol 500mg')).toEqual({ kind: 'exact', medId: '7' });
  });

  // Real-world request (follow-up): "มีอะไรที่ต้องพัฒนาอีกครับเพื่อแอพแม่นยำเรื่องชื่อยา" — an admin-
  // registered hosxpAliases entry (Med.hosxpAliases) matches with exactly the same normalize-
  // then-compare rule as `name` itself — still exact, never fuzzy.
  it('matches a file name against a registered hosxpAliases entry, not just the med\'s own name', () => {
    const withAlias = [med({ id: '8', name: 'Paracetamol 500mg', used30: 1, hosxpAliases: ['PCM 500'] })];
    expect(matchHosxpMed(withAlias, 'PCM 500')).toEqual({ kind: 'exact', medId: '8' });
    // The real name still matches too — registering an alias never breaks the original name.
    expect(matchHosxpMed(withAlias, 'Paracetamol 500mg')).toEqual({ kind: 'exact', medId: '8' });
  });

  it('treats a file name matching two different meds\' aliases/names as ambiguous, never guessed', () => {
    const clashing = [
      med({ id: '9', name: 'Metformin 500mg', used30: 1, hosxpAliases: ['MET 500'] }),
      med({ id: '10', name: 'MET 500', used30: 1 }),
    ];
    expect(matchHosxpMed(clashing, 'MET 500')).toEqual({ kind: 'ambiguous', candidateIds: ['9', '10'] });
  });

  it('a substring match against an alias still only resolves when there is exactly one candidate', () => {
    const withAlias = [med({ id: '11', name: 'Amoxicillin 250 mg', used30: 1, hosxpAliases: ['AMOX 250'] })];
    expect(matchHosxpMed(withAlias, 'AMOX')).toEqual({ kind: 'fuzzy', medId: '11' });
  });
});

// Real-world report: a screenshot of ReconcileScreen's gap-detector showing 100+ "ตัดไม่ครบ"
// items a day, almost all emergency/ICU injectables (Adenosine, Amiodarone, Dopamine, Magnesium
// Sulfate, KCl, ...) kept in stock for rare cases (e.g. a refer-back case from รพ.ยะลา) rather
// than genuinely daily drugs — see Med.dispenseDays30's own doc comment (types.ts) for the full
// story.
describe('isRegularlyDispensed', () => {
  it('treats a med with dispenseDays30 at or above the threshold as regular', () => {
    expect(isRegularlyDispensed(med({ dispenseDays30: 10, used30: 1 }))).toBe(true);
    expect(isRegularlyDispensed(med({ dispenseDays30: 22, used30: 1 }))).toBe(true);
  });

  it('treats a med with real quantity but low day-frequency as NOT regular — the exact false-positive case reported', () => {
    // A real emergency drug: a single big dispense this month (used30 > 0), but only moved on
    // 2 distinct real days — nowhere near "expected to move today."
    expect(isRegularlyDispensed(med({ dispenseDays30: 2, used30: 300 }))).toBe(false);
    expect(isRegularlyDispensed(med({ dispenseDays30: 0, used30: 5 }))).toBe(false);
  });

  it('falls back to the old used30 > 0 bar only when dispenseDays30 has never been computed', () => {
    expect(isRegularlyDispensed(med({ used30: 5 }))).toBe(true); // dispenseDays30 undefined
    expect(isRegularlyDispensed(med({ used30: 0 }))).toBe(false);
  });
});

// Real-world request: "ต้องมีรายละเอียดบอกให้ชัดเจนเลยครับว่ายาในแอพตัวใดไม่ได้ถูกตัดจ่าย ต้องมีเหตุผล
// กำกับ เช่นจำนวนยาที่จ่าย =0 จึงไม่ได้ถูกตัดจำนวน หรือไม่พบชื่อยาในใบ Hosxp หรือสาเหตุอื่นๆ"
describe('hosxpMissReasons', () => {
  const REGULAR_A = med({ id: 'a', name: 'Paracetamol 500mg', used30: 300 });
  const REGULAR_B = med({ id: 'b', name: 'Amoxicillin 250mg', used30: 200 });
  const WARD_OPD = med({ id: 'c', name: 'Insulin NPH', used30: 50, ward: 'opd' });
  const WARD_IPD = med({ id: 'd', name: 'Insulin NPH', used30: 50, ward: 'ipd' });
  const RARE = med({ id: 'e', name: 'Rare Drug', used30: 0 }); // never flagged — see its own reasoning

  it('explains a resolved row with qty=0 as "zero_qty" (not a real problem)', () => {
    const rows = [{ name: 'Paracetamol 500mg', qty: 0, match: { kind: 'exact' as const, medId: 'a' } }];
    const result = hosxpMissReasons([REGULAR_A], rows);
    expect(result).toEqual([{ med: REGULAR_A, reason: { kind: 'zero_qty' } }]);
  });

  it('does not flag a med that WAS resolved with a real qty — that is a normal, successful deduction', () => {
    const rows = [{ name: 'Paracetamol 500mg', qty: 10, match: { kind: 'exact' as const, medId: 'a' } }];
    expect(hosxpMissReasons([REGULAR_A], rows)).toEqual([]);
  });

  it('flags a regularly-dispensed med with nothing resembling its name anywhere in the file as "not_in_file"', () => {
    const rows = [{ name: 'Some Other Drug', qty: 5, match: { kind: 'none' as const } }];
    const result = hosxpMissReasons([REGULAR_A], rows);
    expect(result).toEqual([{ med: REGULAR_A, reason: { kind: 'not_in_file' } }]);
  });

  it('never flags a genuinely-rare med (used30 === 0), even with nothing in the file for it', () => {
    const rows = [{ name: 'Some Other Drug', qty: 5, match: { kind: 'none' as const } }];
    expect(hosxpMissReasons([RARE], rows)).toEqual([]);
  });

  // Real-world report: 100+ false-positive "ตัดไม่ครบ" items a day, almost all emergency/ICU
  // injectables with real but sporadic usage (used30 > 0 from one big order, not daily moves).
  it('never flags a med with real quantity but low day-frequency (dispenseDays30) — the exact false-positive case reported', () => {
    const emergencyDrug = med({ id: 'f', name: 'Adenosine 3 mg/ml Vial', used30: 30, dispenseDays30: 2 });
    const rows = [{ name: 'Some Other Drug', qty: 5, match: { kind: 'none' as const } }];
    expect(hosxpMissReasons([emergencyDrug], rows)).toEqual([]);
  });

  it('flags the OPD/IPD same-name collision specifically as a ward clash', () => {
    const rows = [{ name: 'Insulin NPH', qty: 8, match: { kind: 'ambiguous' as const, candidateIds: ['c', 'd'] } }];
    const result = hosxpMissReasons([WARD_OPD, WARD_IPD], rows);
    expect(result).toEqual([
      { med: WARD_OPD, reason: { kind: 'ambiguous', fileText: 'Insulin NPH', otherNames: ['Insulin NPH'], wardClash: true } },
      { med: WARD_IPD, reason: { kind: 'ambiguous', fileText: 'Insulin NPH', otherNames: ['Insulin NPH'], wardClash: true } },
    ]);
  });

  it('flags a genuine multi-drug name clash (not an OPD/IPD pair) with the other candidate names named', () => {
    const similarA = med({ id: 'x', name: 'Metformin 500mg', used30: 100 });
    const similarB = med({ id: 'y', name: 'Metformin 850mg', used30: 100 });
    const rows = [{ name: 'Metformin', qty: 12, match: { kind: 'ambiguous' as const, candidateIds: ['x', 'y'] } }];
    const result = hosxpMissReasons([similarA, similarB], rows);
    expect(result).toEqual([
      { med: similarA, reason: { kind: 'ambiguous', fileText: 'Metformin', otherNames: ['Metformin 850mg'], wardClash: false } },
      { med: similarB, reason: { kind: 'ambiguous', fileText: 'Metformin', otherNames: ['Metformin 500mg'], wardClash: false } },
    ]);
  });

  it('classifies every regularly-dispensed med independently across a realistic mixed file', () => {
    const rows = [
      { name: 'Paracetamol 500mg', qty: 10, match: { kind: 'exact' as const, medId: 'a' } }, // deducted fine
      { name: 'Amoxicillin 250mg', qty: 0, match: { kind: 'exact' as const, medId: 'b' } }, // zero_qty
      // Insulin NPH never appears in this file at all → ward meds both read 'not_in_file'
    ];
    const result = hosxpMissReasons([REGULAR_A, REGULAR_B, WARD_OPD, WARD_IPD, RARE], rows);
    expect(result).toEqual([
      { med: REGULAR_B, reason: { kind: 'zero_qty' } },
      { med: WARD_OPD, reason: { kind: 'not_in_file' } },
      { med: WARD_IPD, reason: { kind: 'not_in_file' } },
    ]);
  });
});

describe('parAnomaliesFor', () => {
  it('flags Min at or above Max', () => {
    const m = med({ parFloor: 50, floorMin: 60 });
    const codes = parAnomaliesFor(m, 4, 28).map((a) => a.code);
    expect(codes).toContain('min_ge_max');
    const m2 = med({ parFloor: 50, floorMin: 50 });
    expect(parAnomaliesFor(m2, 4, 28).map((a) => a.code)).toContain('min_ge_max');
  });

  it('does not flag Min genuinely below Max', () => {
    const m = med({ parFloor: 50, floorMin: 25 });
    expect(parAnomaliesFor(m, 4, 28).map((a) => a.code)).not.toContain('min_ge_max');
  });

  it('flags par substock smaller than par หน้างาน for a substock-using med', () => {
    const m = med({ parFloor: 100, parSub: 50, floorMin: 20, noSubstock: false });
    expect(parAnomaliesFor(m, 4, 28).map((a) => a.code)).toContain('sub_lt_floor');
  });

  it('does not flag par substock < par floor for a noSubstock med (the field is meaningless there)', () => {
    const m = med({ parFloor: 100, parSub: 50, floorMin: 20, noSubstock: true });
    expect(parAnomaliesFor(m, 4, 28).map((a) => a.code)).not.toContain('sub_lt_floor');
  });

  it('flags real usage with no par หน้างาน/par substock set at all', () => {
    const m = med({ parFloor: 0, parSub: 0, floorMin: 0, used30: 300, noSubstock: false });
    const codes = parAnomaliesFor(m, 4, 28).map((a) => a.code);
    expect(codes).toContain('no_par_floor');
    expect(codes).toContain('no_par_sub');
  });

  it('a clean, internally-consistent med with no usage stats has no anomalies', () => {
    const m = med({ parFloor: 50, parSub: 100, floorMin: 25, used30: 0, usedPrev30: 0 });
    expect(parAnomaliesFor(m, 4, 28)).toEqual([]);
  });

  it('flags a par far off from what real usage suggests, as a review (not error)', () => {
    // daily = used30/30 = 10/day; suggested floor ≈ roundStep(10*4*1) = 40 — current par of
    // 2000 is 50x that, well past the 3x threshold.
    const m = med({ parFloor: 2000, parSub: 3000, floorMin: 1000, used30: 300, volatility: 1 });
    const anomaly = parAnomaliesFor(m, 4, 28).find((a) => a.code === 'floor_far_from_suggested');
    expect(anomaly?.severity).toBe('review');
  });

  it('ignores an inactive med entirely', () => {
    const m = med({ active: false, parFloor: 50, floorMin: 60 });
    expect(parAnomaliesFor(m, 4, 28)).toEqual([]);
  });

  it('flags zero stock + never-configured par + no usage as a review (the one gap no_par_floor does not cover)', () => {
    const m = med({ parFloor: 0, parSub: 0, floorMin: 0, floor: 0, used30: 0 });
    const codes = parAnomaliesFor(m, 4, 28).map((a) => a.code);
    expect(codes).toContain('floor_zero_no_par');
    expect(codes).not.toContain('no_par_floor'); // that one only fires when used30 > 0
  });

  it('does not flag floor_zero_no_par once real usage exists (no_par_floor covers that case instead)', () => {
    const m = med({ parFloor: 0, parSub: 0, floorMin: 0, floor: 0, used30: 10 });
    expect(parAnomaliesFor(m, 4, 28).map((a) => a.code)).not.toContain('floor_zero_no_par');
  });

  it('does not flag floor_zero_no_par once a floor par has actually been configured', () => {
    const m = med({ parFloor: 50, parSub: 0, floorMin: 25, floor: 0, used30: 0 });
    expect(parAnomaliesFor(m, 4, 28).map((a) => a.code)).not.toContain('floor_zero_no_par');
  });
});

describe('subTone', () => {
  // Same fix/reasoning as toneFor() above, applied to the substock ratio.
  it('never claims "healthy" for an unconfigured par, regardless of current qty', () => {
    expect(subTone(5, 0)).toBe('var(--amber)');
    expect(subTone(0, 0)).toBe('var(--amber)');
  });

  it('thresholds at the documented 34%/75% of par once a real par is set', () => {
    expect(subTone(33, 100)).toBe('var(--red)');
    expect(subTone(74, 100)).toBe('var(--amber)');
    expect(subTone(75, 100)).toBe('var(--green)');
  });
});

// Regression test for a real request: "อยากให้เมื่อมีการ merge เข้า main แล้ว อยากให้มีการอัพเดต
// เวอชั่นที่รวดเร็ว" — see this function's own doc comment (selectors.ts) and AppContext.tsx's
// meta/settings onSnapshot handler for the full real-time-update-notice design this one decision
// drives.
describe('isNewerVersionAvailable', () => {
  it('is true when Firestore carries a different version than the one actually running', () => {
    expect(isNewerVersionAvailable('3.129.0', '3.128.1')).toBe(true);
  });

  it('is false once every open tab has caught up to the same version', () => {
    expect(isNewerVersionAvailable('3.128.1', '3.128.1')).toBe(false);
  });

  it('is false when the field has never been published yet (undefined) or is blank', () => {
    expect(isNewerVersionAvailable(undefined, '3.128.1')).toBe(false);
    expect(isNewerVersionAvailable('', '3.128.1')).toBe(false);
  });
});

describe('buildReconcileMonth / parseHosxpDayReport — month calendar of HOSxP attachment', () => {
  const regular = (id: string, name: string) => med({ id, name, active: true, used30: 100, dispenseDays30: 20 });
  const A = regular('a', 'Paracetamol 500mg');
  const B = regular('b', 'Amlodipine 5mg');
  const base = { monthIso: '2026-11', todayIso: '2026-11-19', regularMeds: [A, B], reports: [] as NonNullable<ReturnType<typeof parseHosxpDayReport>>[] };

  it('classifies attached / partial / missing / weekend / today / future', () => {
    const deductedByDay = new Map<string, Set<string>>([
      ['2026-11-17', new Set(['a', 'b'])], // attached
      ['2026-11-18', new Set(['a'])],      // partial: b missing
    ]);
    const days = buildReconcileMonth({ ...base, deductedByDay });
    const by = (iso: string) => days.find((d) => d.dateIso === iso)!;
    expect(by('2026-11-17').status).toBe('attached');
    expect(by('2026-11-18').status).toBe('partial');
    expect(by('2026-11-18').missing.map((m) => m.med.name)).toEqual(['Amlodipine 5mg']);
    expect(by('2026-11-16').status).toBe('missing');   // Monday, nothing attached
    expect(by('2026-11-15').status).toBe('weekend');   // Sunday, nothing attached
    expect(by('2026-11-19').status).toBe('today');
    expect(by('2026-11-20').status).toBe('future');
    expect(days).toHaveLength(30);
  });

  it('a weekend covered by a Monday catch-up file shows as attached, not weekend', () => {
    const deductedByDay = new Map([['2026-11-14', new Set(['a', 'b'])]]); // Saturday
    expect(buildReconcileMonth({ ...base, deductedByDay }).find((d) => d.dateIso === '2026-11-14')!.status).toBe('attached');
  });

  it('attaches the persisted reason (including zero_qty) to each undeducted med, else "unknown"', () => {
    const report = parseHosxpDayReport('สรุป\n2026-11-18..2026-11-18\n[zero_qty] Amlodipine 5mg | [not_in_file] Other\nSOME RAW NAME | ANOTHER\n5:100:Paracetamol', 1000)!;
    expect(report.fingerprint).toBe('5:100:Paracetamol');
    expect(report.unmatchedNames).toEqual(['SOME RAW NAME', 'ANOTHER']);
    const deductedByDay = new Map([['2026-11-18', new Set(['a'])], ['2026-11-17', new Set(['a'])]]);
    const days = buildReconcileMonth({ ...base, deductedByDay, reports: [report] });
    expect(days.find((d) => d.dateIso === '2026-11-18')!.missing[0].reason).toBe('zero_qty');
    expect(days.find((d) => d.dateIso === '2026-11-17')!.missing[0].reason).toBe('unknown'); // no report covers it
  });

  it('returns null for a note without a date-range line', () => {
    expect(parseHosxpDayReport('no range here', 1)).toBeNull();
  });
});

describe('userStatusOf / userActivityByName', () => {
  it('separates pending, disabled and rejected inactive accounts; legacy inactive docs stay pending', async () => {
    const { userStatusOf } = await import('./selectors');
    expect(userStatusOf({ active: true })).toBe('active');
    expect(userStatusOf({ active: false })).toBe('pending');
    expect(userStatusOf({ active: false, approvedAt: 5 })).toBe('disabled');
    expect(userStatusOf({ active: false, disabledAt: 5 })).toBe('disabled');
    expect(userStatusOf({ active: false, rejectedAt: 5, approvedAt: 1 })).toBe('rejected');
  });
  it('counts logins and actions per display name and tracks the latest action', async () => {
    const { userActivityByName } = await import('./selectors');
    const m = userActivityByName(
      [{ type: 'login', by: 'ก', ts: 1 }, { type: 'login', by: 'ก', ts: 2 }, { type: 'idle_logout', by: 'ก', ts: 3 }],
      [{ by: 'ก', ts: 10 }, { by: 'ก', ts: 30 }, { by: 'ข', ts: 5 }, { ts: 9 }],
    );
    expect(m.get('ก')).toEqual({ logins: 2, actions: 2, lastActionTs: 30 });
    expect(m.get('ข')).toEqual({ logins: 0, actions: 1, lastActionTs: 5 });
  });
});

describe('diagnoseMiss — why a regularly-dispensed med got no deduction', () => {
  const mk = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    id, code: 'C' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
    parSub: 0, parFloor: 0, floor: 0, bin: id, used30: 10, usedPrev30: 10, volatility: 0, ...extra,
  }) as unknown as import('../types').Med;

  it('suggests an alias when a file name is the same drug spelled differently, and says what differs', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Risperidone 1 mg เม็ด');
    const d = diagnoseMiss(med, ['RISPERIDONE 1 MG TAB (Risperdal)', 'Paracetamol 500 mg'], [med]);
    expect(d.verdict).toBe('rename_candidate');
    expect(d.candidates[0].fileName).toBe('RISPERIDONE 1 MG TAB (Risperdal)');
    expect(d.candidates[0].numbers).toBe('equal');
    expect(d.candidates[0].onlyInFile).toContain('risperdal');
  });

  it('never suggests an alias for the same drug at a different strength', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Risperidone 1 mg เม็ด');
    const d = diagnoseMiss(med, ['RISPERIDONE 2 MG TAB'], [med]);
    expect(d.verdict).toBe('strength_mismatch');
    expect(d.candidates[0].numbers).toBe('differs');
  });

  it('prefers a strength-compatible candidate over a higher-scoring different-strength one', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Risperidone 1 mg เม็ด');
    const d = diagnoseMiss(med, ['RISPERIDONE 2 MG TAB', 'Risperidone film 1 mg.'], [med]);
    expect(d.verdict).toBe('rename_candidate');
    expect(d.candidates[0].fileName).toBe('Risperidone film 1 mg.');
  });

  it('says "probably not dispensed" when nothing resembles it, but "suspicious" for a near-daily drug', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const rare = mk('1', 'VITAMIN K1 - PL 1 mg. Amphule', { dispenseDays30: 12 });
    const daily = mk('2', 'Amlodipine 10 mg เม็ด', { dispenseDays30: 28 });
    expect(diagnoseMiss(rare, ['Paracetamol 500 mg'], [rare, daily]).verdict).toBe('likely_no_dispense');
    expect(diagnoseMiss(daily, ['Paracetamol 500 mg'], [rare, daily]).verdict).toBe('suspicious');
    // the figure counts calendar days out of 30, not business days out of 21: 20 days is two days in three, so a day without it is ordinary
    expect(diagnoseMiss({ ...daily, dispenseDays30: 20 }, ['Paracetamol 500 mg'], [rare, daily]).verdict).toBe('likely_no_dispense');
    expect(diagnoseMiss({ ...daily, dispenseDays30: 31 }, ['Paracetamol 500 mg'], [rare, daily]).dispenseDays30).toBe(30);
  });

  it('ignores file names that already resolve to some med', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const a = mk('1', 'Risperidone 1 mg เม็ด');
    const b = mk('2', 'Risperidone 2 mg เม็ด');
    expect(diagnoseMiss(a, ['Risperidone 2 mg เม็ด'], [a, b]).candidates).toHaveLength(0);
  });
});

describe('diagnoseMiss — never offers a one-tap alias for a look-alike that is a different product', () => {
  const mk = (id: string, name: string) => ({
    id, code: 'C' + id, name, unit: 'x', dosageForm: 'x', price: 1, had: false, active: true,
    parSub: 0, parFloor: 0, floor: 0, bin: id, used30: 10, usedPrev30: 10, volatility: 0,
  }) as unknown as import('../types').Med;

  it('Insulin NPH vs Insulin Glargine → needs_review, no safe candidate', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Insulin NPH');
    const d = diagnoseMiss(med, ['Insulin Glargine'], [med]);
    expect(d.verdict).toBe('needs_review');
    expect(d.candidates.every((c) => !c.safe)).toBe(true);
  });

  it('a single drug vs its combination product (+) → needs_review', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Amoxicillin cap 500 mg');
    const d = diagnoseMiss(med, ['AMOXICILLIN 500 MG+CLAVULANATE 125 MG'], [med]);
    expect(d.candidates.every((c) => !c.safe)).toBe(true);
    expect(d.verdict).not.toBe('rename_candidate');
  });

  it('no stated strength on the file side is never "safe" (needs a human)', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Risperidone 1 mg เม็ด');
    expect(diagnoseMiss(med, ['RISPERIDONE (Risperdal)'], [med]).verdict).toBe('needs_review');
  });

  it('same drug, strength stated and equal on both sides, brand extra → safe', async () => {
    const { diagnoseMiss } = await import('./selectors');
    const med = mk('1', 'Risperidone 1 mg เม็ด');
    const d = diagnoseMiss(med, ['RISPERIDONE 1 MG TAB (Risperdal)'], [med]);
    expect(d.verdict).toBe('rename_candidate');
    expect(d.candidates[0].safe).toBe(true);
  });
});

describe('Min/Max/par — blank Min, Max of 1, monthly swings, malformed inputs', () => {
  const mk = (over: Record<string, unknown> = {}) => ({
    id: 'm', code: 'C', name: 'x', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
    parSub: 0, parFloor: 100, floor: 0, bin: 'A', used30: 0, usedPrev30: 0, volatility: 1, ...over,
  }) as unknown as import('../types').Med;

  it('an unset Min falls back to 50% of Max (a blank form field must now stay unset, not become 0)', async () => {
    const { floorMinOf } = await import('./selectors');
    expect(floorMinOf(mk({ parFloor: 100 }))).toBe(50);
    expect(floorMinOf(mk({ parFloor: 100, floorMin: 30 }))).toBe(30);
  });

  it('Max of 1 gets a Min of 1, so a shelf at 0 is flagged low', async () => {
    const { floorMinOf } = await import('./selectors');
    expect(floorMinOf(mk({ parFloor: 1 }))).toBe(1);
    expect(floorMinOf(mk({ parFloor: 0 }))).toBe(0);
  });

  it('par does not collapse after a quiet month: never below the plain two-month average', async () => {
    const { parSuggestionDailyRate, dailyUsageRate } = await import('./selectors');
    const quietAfterBusy = mk({ used30: 100, usedPrev30: 400 });
    const avgRate = dailyUsageRate(mk({ used30: 250 }));
    expect(parSuggestionDailyRate(quietAfterBusy)).toBeCloseTo(avgRate, 6); // blend would be 190 < 250
    // still reacts fully upward to a rising month (70/30 blend > average)
    const rising = mk({ used30: 400, usedPrev30: 100 });
    expect(parSuggestionDailyRate(rising)).toBeCloseTo(dailyUsageRate(mk({ used30: 310 })), 6);
  });

  it('a missing/NaN volatility never produces NaN par numbers', async () => {
    const { suggestPar } = await import('./selectors');
    const s = suggestPar(mk({ used30: 400, usedPrev30: 100, volatility: undefined }), 4, 28)!;
    expect(Number.isFinite(s.floor) && Number.isFinite(s.sub) && Number.isFinite(s.min)).toBe(true);
  });

  it('suggested substock par is never below the suggested shelf par for a med with a substock stage', async () => {
    const { suggestPar } = await import('./selectors');
    const s = suggestPar(mk({ used30: 4000, usedPrev30: 4000, had: true, weekdayPeakFactor: 1.8, recentStockoutDays30: 5 }), 14, 14)!;
    expect(s.sub).toBeGreaterThanOrEqual(s.floor);
  });
});

describe('assessFileCompleteness — is a HOSxP file complete, or are the absent drugs just not dispensed?', () => {
  const mk = (days: number) => ({
    id: 'm' + days + Math.random(), code: 'C', name: 'x', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
    parSub: 0, parFloor: 10, floor: 5, bin: 'A', used30: 100, usedPrev30: 100, volatility: 1, dispenseDays30: days,
  }) as unknown as import('../types').Med;
  // 40 regular drugs dispensed on 14 of the 30 calendar days of the window → ~21 expected absent on a normal day
  const meds = Array.from({ length: 40 }, () => mk(14));

  it('a normal-sized file with about the expected number of absent drugs is "complete"', async () => {
    const { assessFileCompleteness } = await import('./selectors');
    const r = assessFileCompleteness({ deductedCount: 150, actualAbsent: 22, regularMeds: meds, recentDeductedCounts: [148, 152, 150, 149, 151] });
    expect(r.verdict).toBe('complete');
    expect(r.expectedAbsent).toBe(21);
  });

  it('a file with materially fewer drugs than usual is "incomplete"', async () => {
    const { assessFileCompleteness } = await import('./selectors');
    const r = assessFileCompleteness({ deductedCount: 100, actualAbsent: 14, regularMeds: meds, recentDeductedCounts: [148, 152, 150, 149, 151] });
    expect(r.verdict).toBe('incomplete');
  });

  it('far more absent drugs than chance explains is "incomplete" even if the size looks normal', async () => {
    const { assessFileCompleteness } = await import('./selectors');
    const r = assessFileCompleteness({ deductedCount: 148, actualAbsent: 35, regularMeds: meds, recentDeductedCounts: [148, 152, 150] });
    expect(r.verdict).toBe('incomplete');
  });

  it('is "unknown" (never "complete") with no baseline of earlier days', async () => {
    const { assessFileCompleteness } = await import('./selectors');
    expect(assessFileCompleteness({ deductedCount: 150, actualAbsent: 14, regularMeds: meds, recentDeductedCounts: [150] }).verdict).toBe('unknown');
  });
});

describe('priorReconcileByMed — undo (reversal) rows net out', () => {
  it('a reversal with negative reportedQty cancels the original, so a re-attach deducts in full again', async () => {
    const { priorReconcileByMed } = await import('./selectors');
    const base = { type: 'reconcile_hosxp', medId: 'm1', name: 'X', unit: 'u', by: 'a', coveredFrom: '2026-11-19', coveredTo: '2026-11-19' } as never;
    const orig = { ...(base as object), id: 't1', qty: -100, reportedQty: 150, ts: 1 } as never;
    const rev = { ...(base as object), id: 't2', qty: 100, reportedQty: -150, ts: 2 } as never;
    expect(priorReconcileByMed([orig], '2026-11-19', '2026-11-19').get('m1')).toBe(150);
    expect(priorReconcileByMed([orig, rev], '2026-11-19', '2026-11-19').has('m1')).toBe(false);
  });
});


describe('unusualDispense / weekdaysInRange — pre-commit sanity check', () => {
  const m = (used30: number) => ({ id: 'm', name: 'X', active: true, used30 } as never);
  it('counts weekdays only (at least 1)', async () => {
    const { weekdaysInRange } = await import('./selectors');
    expect(weekdaysInRange('2026-11-19', '2026-11-19')).toBe(1); // Thu
    expect(weekdaysInRange('2026-11-14', '2026-11-16')).toBe(1); // Sat-Mon → Monday only
    expect(weekdaysInRange('2026-11-16', '2026-11-20')).toBe(5);
    expect(weekdaysInRange('2026-11-14', '2026-11-15')).toBe(1); // weekend only → floor of 1
  });
  it('flags a quantity far above the normal daily rate, but not a normal or small one', async () => {
    const { unusualDispense } = await import('./selectors');
    // used30 = 399 → ~20/weekday
    expect(unusualDispense(m(399), 25, 1)).toBeNull();
    expect(unusualDispense(m(399), 60, 1)).toBeNull(); // 3× only
    expect(unusualDispense(m(399), 400, 1)?.kind).toBe('high');
    expect(unusualDispense(m(399), 400, 5)).toBeNull(); // a 5-weekday file legitimately holds ~100
    expect(unusualDispense(m(3), 20, 1)).toBeNull(); // tiny drugs: under the 30-unit absolute floor
  });
  it('flags a big quantity for a drug with no history at all', async () => {
    const { unusualDispense } = await import('./selectors');
    expect(unusualDispense(m(0), 150, 1)?.kind).toBe('no_history');
    expect(unusualDispense(m(0), 20, 1)).toBeNull();
  });
});


describe('hosxpDateCheck — is the attached file provably the right day?', () => {
  it('verified only when the file date equals the covered range AND it is the range that is due', async () => {
    const { hosxpDateCheck } = await import('./selectors');
    const r = { from: '2026-11-19', to: '2026-11-19' };
    expect(hosxpDateCheck(r, '2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19')).toBe('verified');
    expect(hosxpDateCheck({ from: '2026-11-14', to: '2026-11-16' }, '2026-11-14', '2026-11-16', '2026-11-14', '2026-11-19')).toBe('verified'); // catch-up inside the due window
  });
  it('flags an unreadable file date, a covered range that differs from the file, and a day that is not due', async () => {
    const { hosxpDateCheck } = await import('./selectors');
    expect(hosxpDateCheck(null, '2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19')).toBe('unreadable');
    expect(hosxpDateCheck({ from: '2026-11-18', to: '2026-11-18' }, '2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19')).toBe('mismatch');
    expect(hosxpDateCheck({ from: '2026-11-18', to: '2026-11-18' }, '2026-11-18', '2026-11-18', '2026-11-19', '2026-11-19')).toBe('off_schedule'); // already reconciled day
  });
});


describe('suggestPar — the busiest weekday counts once per cover window (not on every day)', () => {
  const m = (over: Record<string, unknown>) => ({ id: 'm', name: 'x', unit: 'u', active: true, parFloor: 100, parSub: 400, floor: 0, used30: 600, usedPrev30: 0, volatility: 1, ...over }) as unknown as Parameters<typeof suggestPar>[0];

  it('Max = daily × (N − 1 + f): N = 4 days, f = 2 → ×1.25, not ×2', () => {
    const base = parBreakdown(m({}), 4, 28)!, withF = parBreakdown(m({ weekdayPeakFactor: 2 }), 4, 28)!;
    expect(withF.weekdayEffective).toBeCloseTo(1.25, 10);
    expect(withF.avgFloor).toBe(roundStep(base.daily * 4 * 1.25));
    expect(withF.avgFloor).toBeLessThan(roundStep(base.daily * 4 * 2)); // the old whole-window multiplier
  });

  it('a 1-day cover window keeps the full factor (the whole window IS the peak day)', () => {
    expect(parBreakdown(m({ weekdayPeakFactor: 2 }), 1, 28)!.weekdayEffective).toBe(2);
  });

  it('no weekday pattern → factor 1, and the raw ratio is still reported for display', () => {
    const b = parBreakdown(m({}), 4, 28)!;
    expect(b.weekdayEffective).toBe(1);
    expect(parBreakdown(m({ weekdayPeakFactor: 1.6 }), 4, 28)!.weekdayFactor).toBe(1.6);
  });

  it('never ends up below the plain no-pattern par', () => {
    for (const f of [1, 1.2, 1.5, 3]) for (const days of [1, 2, 4, 7]) {
      expect(suggestPar(m({ weekdayPeakFactor: f }), days, 28)!.floor).toBeGreaterThanOrEqual(suggestPar(m({}), days, 28)!.floor);
    }
  });
});

describe('defaultFloorMin / bulk "Min = 50% of Max" — never 0 for a Max ≥ 1', () => {
  it('matches floorMinOf for an unset Min, including the Max-1 case', () => {
    for (const parFloor of [0, 1, 2, 3, 10, 55, 400]) {
      expect(defaultFloorMin(parFloor)).toBe(floorMinOf({ parFloor } as Med));
    }
    expect(defaultFloorMin(1)).toBe(1);
  });
});

describe('subMin ≥ par is flagged', () => {
  it('reports submin_ge_par as an error for a stored Min substock at/above par', () => {
    const m = { id: 'm', code: 'c', name: 'n', unit: 'u', active: true, used30: 0, usedPrev30: 0, parFloor: 100, parSub: 500, subMin: 500, floor: 50 } as unknown as Med;
    expect(parAnomaliesFor(m, 4, 21).map((a) => a.code)).toContain('submin_ge_par');
    expect(parAnomaliesFor({ ...m, subMin: 200 } as Med, 4, 21).map((a) => a.code)).not.toContain('submin_ge_par');
  });
});

describe('transferShortfalls — drugs the "เติมตาม par" fill cannot complete', () => {
  const lot = (medId: string, qty: number) => ({ id: 'l' + medId, code: 'L' + medId, medId, lotNo: '1', exp: 0, qty, loc: 'x' });
  const stateOf = (meds: Med[], lots: ReturnType<typeof lot>[]) => ({ meds, lots }) as unknown as AppState;
  const low = { parFloor: 100, floor: 20, floorMin: 50 }; // below Min, wants 80 (step 10)

  it('lists a drug below Min whose substock holds less than it wants, with the missing amount', () => {
    const m = med({ id: 'a', ...low });
    expect(wantTransferQty(m)).toBe(80);
    const r = transferShortfalls(stateOf([m], [lot('a', 30)]));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ want: 80, avail: 30, gap: 50 });
  });
  it('lists a drug with NO substock at all (the fill would silently skip it)', () => {
    const r = transferShortfalls(stateOf([med({ id: 'a', ...low })], []));
    expect(r[0]).toMatchObject({ avail: 0, gap: 80 });
  });
  it('leaves out drugs that substock fully covers, that are at/above Min, on hold, inactive, or have no substock stage', () => {
    const meds = [
      med({ id: 'covered', ...low }),
      med({ id: 'above', parFloor: 100, floor: 60, floorMin: 50 }),
      med({ id: 'inactive', ...low, active: false }),
      med({ id: 'nosub', ...low, noSubstock: true }),
    ];
    expect(transferShortfalls(stateOf(meds, [lot('covered', 999), lot('above', 0), lot('inactive', 0)]))).toEqual([]);
  });
  it('sorts the worst proportional gap first', () => {
    const a = med({ id: 'a', ...low });           // wants 80, has 40 → half missing
    const b = med({ id: 'b', ...low });           // wants 80, has 0 → all missing
    const r = transferShortfalls(stateOf([a, b], [lot('a', 40)]));
    expect(r.map((x) => x.med.id)).toEqual(['b', 'a']);
  });
});

describe('reconcile covered dates before the app existed', () => {
  const row = (coveredTo: string, ts: number) => ({ id: 't' + ts, type: 'reconcile_hosxp', medId: 'a', qty: -1, ts, coveredFrom: coveredTo, coveredTo }) as unknown as Tx;
  it('isPlausibleCoveredDay: the launch day and later pass, earlier days and blanks do not', () => {
    expect(isPlausibleCoveredDay(APP_LIVE_FROM_ISO)).toBe(true);
    expect(isPlausibleCoveredDay('2026-12-01')).toBe(true);
    expect(isPlausibleCoveredDay('2012-07-04')).toBe(false);
    expect(isPlausibleCoveredDay(null)).toBe(false);
    expect(isPlausibleCoveredDay('')).toBe(false);
  });
  it('a newest row stating 2012 is skipped in favour of the newest believable one, or null when there is none', () => {
    const t = Date.UTC(2026, 11, 8);
    expect(lastReconcileCoveredToIso([row('2012-07-04', t), row('2026-12-04', t - 1000)])).toBe('2026-12-04');
    expect(lastReconcileCoveredToIso([row('2012-07-04', t)])).toBeNull();
  });
  it('a fetched server row older than the app is ignored too', () => {
    expect(effectiveLastCoveredTo([], { coveredTo: '2012-07-04', uncertain: false })).toBeNull();
    expect(effectiveLastCoveredTo([], { coveredTo: '2026-12-04', uncertain: false })).toBe('2026-12-04');
  });
});

describe('reconcile calendar — a normal day is "attached", only a short/odd file is "partial"', () => {
  // 60 regular drugs, each dispensed on 20 of the 30 calendar days → ~20 absent on a normal day
  const regular = Array.from({ length: 60 }, (_, i) => med({ id: 'r' + i, name: 'Drug ' + i, active: true, used30: 100, dispenseDays30: 20 }));
  const ids = (n: number, from = 0) => new Set(regular.slice(from, from + n).map((m) => m.id as string));
  const base = { monthIso: '2026-11', todayIso: '2026-11-30', regularMeds: regular, reports: [] as NonNullable<ReturnType<typeof parseHosxpDayReport>>[] };
  const history = () => new Map<string, Set<string>>([
    ['2026-10-26', ids(40)], ['2026-10-27', ids(41)], ['2026-10-28', ids(39)], ['2026-10-29', ids(40)], ['2026-10-30', ids(42)],
  ]);
  it('a file of the usual size with the usual handful of drugs absent is attached (not amber)', () => {
    const by = history(); by.set('2026-11-02', ids(40));
    const d = buildReconcileMonth({ ...base, deductedByDay: by }).find((x) => x.dateIso === '2026-11-02')!;
    expect(d.missing.length).toBe(20);
    expect(d.completeness?.verdict).toBe('complete');
    expect(d.status).toBe('attached');
  });
  it('a file with far fewer drugs than usual stays partial', () => {
    const by = history(); by.set('2026-11-02', ids(25));
    const d = buildReconcileMonth({ ...base, deductedByDay: by }).find((x) => x.dateIso === '2026-11-02')!;
    expect(d.completeness?.verdict).toBe('incomplete');
    expect(d.status).toBe('partial');
  });
  it('one multi-day catch-up file counts once in the "typical size" baseline, not once per day it covers', () => {
    expect(dedupeConsecutiveCounts([40, 41, 60, 60, 60, 60, 60, 38])).toEqual([40, 41, 60, 38]);
    expect(dedupeConsecutiveCounts([])).toEqual([]);
  });
});

describe('buildReconcileMonth — admin acknowledgements', () => {
  const A = med({ id: 'a', name: 'Paracetamol 500mg', active: true, used30: 100, dispenseDays30: 20 });
  const base = { monthIso: '2026-11', todayIso: '2026-11-19', regularMeds: [A], reports: [] as NonNullable<ReturnType<typeof parseHosxpDayReport>>[], deductedByDay: new Map<string, Set<string>>() };
  const ack = (iso: string) => ({ iso, by: 'admin', ts: 1, note: 'x' });
  it('a marked working day with no import shows as attached with the mark; unmarked days are unchanged', () => {
    const days = buildReconcileMonth({ ...base, acks: [ack('2026-11-16')] });
    const d = days.find((x) => x.dateIso === '2026-11-16')!;
    expect(d.status).toBe('attached');
    expect(d.acknowledged?.by).toBe('admin');
    expect(days.find((x) => x.dateIso === '2026-11-17')!.status).toBe('missing');
  });
  it('a mark on a weekend or a future day changes nothing', () => {
    const days = buildReconcileMonth({ ...base, acks: [ack('2026-11-15'), ack('2026-11-25')] });
    expect(days.find((x) => x.dateIso === '2026-11-15')!.status).toBe('weekend');
    expect(days.find((x) => x.dateIso === '2026-11-25')!.status).toBe('future');
  });
  it('a day that really has an import ignores the mark (the real data wins)', () => {
    const days = buildReconcileMonth({ ...base, deductedByDay: new Map([['2026-11-17', new Set(['a'])]]), acks: [ack('2026-11-17')] });
    expect(days.find((x) => x.dateIso === '2026-11-17')!.acknowledged).toBeUndefined();
  });
});

describe('account display names', () => {
  it('normalizeDisplayName collapses whitespace; displayNameKey ignores case and spacing', () => {
    expect(normalizeDisplayName('  ภก.อัสมา   คำเจริญ ')).toBe('ภก.อัสมา คำเจริญ');
    expect(displayNameKey('Kim   LEE')).toBe(displayNameKey(' kim lee '));
    expect(displayNameKey('Kim Lee')).not.toBe(displayNameKey('Kim Leeds'));
  });
  it('activityForUser adds up the current name and every earlier name', () => {
    const map = new Map([
      ['อัสมา คำเจริญ', { logins: 2, actions: 10, lastActionTs: 500 }],
      ['อัสมา', { logins: 1, actions: 4, lastActionTs: 900 }],
      ['คนอื่น', { logins: 9, actions: 9, lastActionTs: 1 }],
    ]);
    expect(activityForUser(map, { name: 'ภก.อัสมา', previousNames: ['อัสมา', 'อัสมา คำเจริญ'] })).toEqual({ logins: 3, actions: 14, lastActionTs: 900 });
    expect(activityForUser(map, { name: 'ไม่มีใคร' })).toBeUndefined();
    expect(activityForUser(map, { name: 'คนอื่น' })).toEqual({ logins: 9, actions: 9, lastActionTs: 1 });
  });
});

describe('found in the flow audit of 26 Dec 2026', () => {
  it('attaching a missing older file afterwards does not move "done up to" back', () => {
    const row = (id: string, day: string, ts: number): Tx => ({ id, type: 'reconcile_hosxp', name: 'A', medId: 'a', qty: -1, unit: 'เม็ด', by: 'x', ts, coveredFrom: day, coveredTo: day } as Tx);
    const older = row('late', '2026-12-22', 300), newer = row('done', '2026-12-24', 200);
    expect(lastReconcileCoveredToIso([older, newer])).toBe('2026-12-24');
    expect(lastReconcileCoveredToIso([newer, older])).toBe('2026-12-24');
  });
  it('days without a reconcile count working days only, and not today', () => {
    // Fri 18 · Sat 19 · Sun 20 · Mon 21 · Tue 22 (today) December 2026; Friday was done
    const rows = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((date, i) => ({ date, reconciledToday: i === 0 }));
    expect(missedReconcileDays(rows, '2026-12-22')).toBe(1);
  });
  it('a one-day range is one day, so "times per day" is not halved', () => {
    expect(inclusiveDays('2026-12-22', '2026-12-22')).toBe(1);
    expect(inclusiveDays('2026-11-23', '2026-12-22')).toBe(30);
  });
  it('an empty shelf with no Max set yet is not "urgent": urgent is always a part of "below Min"', () => {
    expect(isUrgentLow(med({ parFloor: 0, floor: 0 }))).toBe(false);
    expect(isUrgentLow(med({ parFloor: 1, floor: 0 }))).toBe(true);
    for (const parFloor of [0, 1, 2, 5, 40, 300]) for (let floor = 0; floor <= parFloor; floor++) {
      const m = med({ parFloor, floor });
      if (isUrgentLow(m)) expect(m.floor).toBeLessThan(floorMinOf(m));
    }
  });
  it('Min 1 on a shelf for one unit is right, not an error; Min 2 on a shelf for two still is one', () => {
    expect(parAnomaliesFor(med({ parFloor: 1, floorMin: 1 }), 4, 28).map((a) => a.code)).not.toContain('min_ge_max');
    expect(parAnomaliesFor(med({ parFloor: 2, floorMin: 2 }), 4, 28).map((a) => a.code)).toContain('min_ge_max');
  });
});


describe('HOSxP names — never the wrong drug, never silently none', () => {
  const med = (id: string, name: string, over: Partial<Med> = {}) => ({ id, name, unit: 'เม็ด', active: true, used30: 0, ...over }) as unknown as Med;
  it('a name inside another drug\'s name is not a match, and neither is a file name with an extra word, strength or form', () => {
    expect(matchHosxpMed([med('b12', 'Demovit B 12 tab')], 'Demovit B 1').kind).toBe('none');
    expect(matchHosxpMed([med('a', 'Demozol 500 mg')], 'Demozol 500 mg XR').kind).toBe('none');
    expect(matchHosxpMed([med('a', 'Demozol 500 mg')], 'Demozol 500 mg vial').kind).toBe('fuzzy');
    expect(matchHosxpMed([med('a', 'Demozol 500 mg เม็ด')], 'Demozol 500 mg').kind).toBe('fuzzy');
  });
  it('a hospital remark in the name does not hide a drug the app tracks: it asks instead of skipping', () => {
    const meds = [med('t', 'Alphacillin + Betabactam (Democin) 4.5 g.', { unit: 'Vial' }), med('m', 'Demopenem 1 g.', { unit: 'Vial' })];
    expect(autoSkipReason(meds, [], 'Democin-ยาไม่มีใช้ในรพ. 4.5 g. Vial')).toBeNull();
    expect(suggestMedsForFileName(meds, 'Demopenem - ไม่มีในบัญชียา รพ. 1 g. Vial')[0]).toMatchObject({ med: { id: 'm' }, diff: { safe: true } });
    expect(autoSkipReason(meds, [], 'Otherol - ไม่มียานี้ในบัญชียา รพ.กรงปินัง 5 mg เม็ด')).toBe('unregistered');
    expect(autoSkipReason([med('k', 'KDm 500 mg เม็ด')], [], 'KDm 750 mg เม็ด')).toBeNull(); // a three-letter name counts when it is the same
  });
  it('one-tap pairing needs the same strength with its unit, the same form and measure, and no SR/forte of its own', () => {
    const safe = (app: string, file: string) => suggestMedsForFileName([med('a', app)], file)[0]?.diff.safe ?? false;
    expect(safe('Demozol 10 mg เม็ด', 'Demozol film coated 10 mg. tab')).toBe(true);
    expect(safe('Demozol 10 mg เม็ด', 'Demozol 10 mcg tab')).toBe(false);
    expect(safe('Demozol 10 mg เม็ด', 'Demozol SR 10 mg tab')).toBe(false);
    expect(safe('Demozol 10 mg เม็ด', 'Demozol 10 mg amphule')).toBe(false);
    expect(suggestMedsForFileName([med('i', 'Demoinsulin 100 units/ml Vial (10 ml)')], 'Demoinsulin 100 units/ml. unit')[0]!.diff).toMatchObject({ form: 'unit', safe: false });
  });
  it('"unusual" is measured against a day the drug is given: a clinic day passes, a wrong unit does not', () => {
    const clinic = med('c', 'Demoformin 500 mg เม็ด', { used30: 4000, dispenseDays30: 8 } as Partial<Med>); // 500 on each of 8 days
    expect(unusualDispense(clinic, 1500, 1, 1)).toBeNull();
    expect(unusualDispense(clinic, 6000, 1, 1)?.kind).toBe('high');
    const vial = med('v', 'Demoinsulin Vial', { unit: 'Vial', used30: 12, dispenseDays30: 10 } as Partial<Med>);
    expect(unusualDispense(vial, 20, 1, 1)?.kind).toBe('high'); // 20 units booked as 20 vials
    expect(unusualDispense(vial, 4, 1, 1)).toBeNull();
    expect(unusualDispense(med('n', 'Newdrug Vial', { unit: 'Vial' }), 40, 1, 1)?.kind).toBe('no_history');
    expect(unusualDispense(med('n', 'Newdrug เม็ด'), 40, 1, 1)).toBeNull();
  });
  it('says what is doubtful about a file, and nothing about a normal one', () => {
    const f = { name: 'x', rowCount: 1, totalQty: 1, dateRange: null, fingerprint: '' };
    expect(hosxpReadWarnings({ ...f, unread: [], missingNos: [], totals: { ok: 1, wrong: null } })).toEqual([]);
    expect(hosxpReadWarnings({ ...f, unread: ['3 · Drug'], missingNos: [2], totals: { ok: 0, wrong: { stated: 9, read: 5 } } })).toHaveLength(3);
  });
  it('an older day report without the left-out line still reads', () => {
    expect(parseHosxpDayReport('x\n2026-11-20..2026-11-20\n\n\n1:2:A', 1)!.leftOut).toBeUndefined();
  });
});
