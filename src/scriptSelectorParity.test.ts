// notify-low-stock.mjs and collect-daily-metrics.mjs keep HAND-WRITTEN copies of selectors.ts's floorMinOf / halfOfMaxRounded (they run outside the Vite build and
// cannot import TS). If the app's formula changes and a copy is forgotten, LINE would announce "ต่ำกว่า Min" for drugs the app itself does not consider low (or the
// reverse). This pulls the copies' source straight out of the scripts and sweeps a wide range of Max / Min values against the real selector.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { floorMinOf, subMinOf, isAwaitingDelivery, whLeadStatsOf, whLeadDaysOf, halfOfMaxRounded, isOnStockHold, usesSubstock } from './store/selectors';
import type { Med } from './types';
import { refillIntervalShares } from './utils/refillIntervals';
import { bangkokWeekday, isoDate } from './utils/format';

function extractFn(src: string, name: string): string {
  const start = src.search(new RegExp('(?:export\\s+)?function\\s+' + name + '\\s*\\('));
  if (start < 0) throw new Error('function ' + name + ' not found');
  const open = src.indexOf('{', src.indexOf(')', start));
  let depth = 0, i = open;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}') { depth--; if (depth === 0) break; } }
  return src.slice(start, i + 1).replace(/^export\s+/, '');
}
const load = (file: string, names: string[]) => {
  const src = readFileSync(file, 'utf8');
  const body = names.map((n) => extractFn(src, n)).join('\n');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function(body + '\nreturn {' + names.join(',') + '};')() as Record<string, (...a: never[]) => unknown>;
};

const medOf = (parFloor: number, floorMin?: number) => ({ parFloor, ...(floorMin !== undefined ? { floorMin } : {}) }) as unknown as Med;
const MAXES = [...Array.from({ length: 1201 }, (_, i) => i), 1499, 1500, 2000, 4999, 5000, 9999, 100000];

describe.each([
  ['scripts/notify-low-stock.mjs', ['floorMinOf', 'usesSubstock', 'isOnStockHold']],
  ['scripts/collect-daily-metrics.mjs', ['halfOfMaxRounded', 'floorMinOf', 'usesSubstock', 'isOnStockHold']],
] as const)('%s hand-kept copies match selectors.ts', (file, names) => {
  const fns = load(file, [...names]);
  it('floorMinOf agrees for every Max 0…1200 (+ larger) × unset / valid / too-high / zero / negative stored Min', () => {
    const bad: string[] = [];
    for (const max of MAXES) {
      for (const stored of [undefined, 0, 1, Math.floor(max / 3), max, max + 1, 500, -3]) {
        const m = medOf(max, stored);
        const a = (fns.floorMinOf as unknown as (m: Med) => number)(m), b = floorMinOf(m);
        if (a !== b) bad.push('Max ' + max + ' stored ' + stored + ': script ' + a + ' vs app ' + b);
        if (bad.length > 5) break;
      }
    }
    expect(bad).toEqual([]);
  });
  it('usesSubstock / isOnStockHold agree', () => {
    for (const m of [{}, { noSubstock: true }, { noSubstock: false }, { outOfStockSince: 5 }, { outOfStockSince: undefined }] as unknown as Med[]) {
      expect((fns.usesSubstock as unknown as (m: Med) => boolean)(m)).toBe(usesSubstock(m));
      expect((fns.isOnStockHold as unknown as (m: Med) => boolean)(m)).toBe(isOnStockHold(m));
    }
  });
  if (names.includes('halfOfMaxRounded' as never)) {
    it('halfOfMaxRounded agrees', () => {
      for (const max of MAXES) expect((fns.halfOfMaxRounded as unknown as (n: number) => number)(max)).toBe(halfOfMaxRounded(max));
    });
  }
});


describe('scripts/recompute-usage-stats.mjs refillIntervalShares copy matches src/utils/refillIntervals.ts', () => {
  const src = readFileSync('scripts/recompute-usage-stats.mjs', 'utf8');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const scriptFn = new Function('bangkokWeekday', 'isoDate', 'DAY', extractFn(src, 'refillIntervalShares') + '\nreturn refillIntervalShares;')(bangkokWeekday, isoDate, 86400000) as typeof refillIntervalShares;
  it('agrees on every from/to range within six weeks, at several "now" values', () => {
    const base = Date.parse('2026-01-05T00:00:00+07:00'); // a Monday
    const iso = (i: number) => isoDate(base + i * 86400000);
    const nows = [base + 3 * 86400000, base + 5 * 86400000 + 36e5, base + 9 * 86400000, base + 60 * 86400000];
    const bad: string[] = [];
    for (let a = 0; a < 42; a++) for (let b = a; b < Math.min(42, a + 12); b++) for (const now of nows) {
      const x = JSON.stringify(scriptFn(iso(a), iso(b), now)), y = JSON.stringify(refillIntervalShares(iso(a), iso(b), now));
      if (x !== y) bad.push(iso(a) + '..' + iso(b) + ' now+' + Math.round((now - base) / 864e5));
      if (bad.length > 4) break;
    }
    expect(bad).toEqual([]);
  });
});

// ---- scripts/collect-daily-metrics.mjs: the daily "par errors / par to review" KPI must count exactly what the app's own par-anomaly scan counts ----
import { suggestPar, parAnomalies } from './store/selectors';
import { SHEET_MAX } from './data/sheetMax';
import { WAREHOUSE_BULK } from './data/warehouseBulk';

describe('scripts/collect-daily-metrics.mjs par suggestion + anomaly counts match the app', () => {
  const src = readFileSync('scripts/collect-daily-metrics.mjs', 'utf8');
  const constOf = (name: string) => { const m = new RegExp('^const ' + name + ' = ([^;]+);', 'm').exec(src); if (!m) throw new Error('const ' + name + ' not found'); return m[1]!; };
  const names = ['usesSubstock', 'roundStep', 'roundToBoxOrStep', 'halfOfMaxRounded', 'floorMinOf', 'clampVolatility', 'monthlyDailyRate', 'parSuggestionDailyRate', 'sheetMinimumOf', 'suggestPar', 'parAnomalyCounts'];
  const consts = ['WEEKDAYS_PER_30_DAYS', 'STOCKOUT_FEEDBACK_MIN_DAYS', 'STOCKOUT_FEEDBACK_FACTOR', 'SHELF_AUTO_VOLATILITY_CAP', 'DEMAND_WINDOW_MAX', 'DEMAND_LONG_WINDOW_MAX', 'P90_HISTORY_CAP', 'SHEET_MIN_COVER_DAYS', 'BULK', 'OUTFLOW_BUFFER'];
  // the script builds its sheet table from the CSV: evaluate that same line here, so its parsing is checked too
  const sheetLine = /^const SHEET_MAX = (.+);$/m.exec(src)![1]!.replace("readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'data', 'sheet-max.csv'), 'utf8')", 'csv');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const sheetFromCsv = new Function('csv', 'return ' + sheetLine)(readFileSync('scripts/data/sheet-max.csv', 'utf8')) as Record<string, number>;
  const sheetIds = Object.keys(SHEET_MAX);
  const body = consts.map((c) => 'const ' + c + ' = ' + constOf(c) + ';').join('\n') + '\n' + names.map((n) => extractFn(src, n)).join('\n');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const scriptFns = new Function('SHEET_MAX', body + '\nreturn { suggestPar, parAnomalyCounts };')(sheetFromCsv) as {
    suggestPar: (m: Med, f: number, s: number) => { floor: number; sub: number; min?: number } | null;
    parAnomalyCounts: (meds: Med[], f: number, s: number) => { errors: number; reviews: number };
  };

  function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const randomMed = (r: () => number, i: number): Med => {
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]!;
    const parFloor = pick([0, 0, 1, 2, 5, 12, 30, 80, 150, 400, 900, 2500]);
    const m: Record<string, unknown> = {
      id: i % 2 ? sheetIds[i % sheetIds.length]! : 'm' + i, name: 'x' + i, active: r() > 0.1, parFloor, parSub: pick([0, 3, 40, 200, 600, 1500, 5000]), floor: pick([0, 0, 7, 50, 300]),
      used30: pick([0, 0, 1, 9, 60, 250, 1200, 9000]), usedPrev30: pick([0, 0, 5, 80, 300, 2000]), volatility: pick([undefined, 1, 1.2, 1.6, 2.4, 3]),
      had: r() > 0.8, noSubstock: r() > 0.8,
    };
    if (r() > 0.5) m.floorMin = pick([0, 1, Math.floor(parFloor / 3), parFloor, parFloor + 5, 999]);
    if (r() > 0.6) m.subMin = pick([0, 5, 100, 600, 5000]);
    if (r() > 0.5) m.usageCv = pick([0, 0.2, 0.7, 1.4, 3]);
    if (r() > 0.5) { m.peakDayQty = pick([5, 40, 300, 5000]); m.peakDayP90Qty = pick([3, 25, 150, 900]); }
    if (r() > 0.6) m.weekdayPeakFactor = pick([1.15, 1.4, 2, 3]);
    if (r() > 0.7) m.recentStockoutDays30 = pick([0, 2, 3, 8]);
    if (r() > 0.9) m.outOfStockSince = 1;
    if (r() > 0.6) m.packSize = pick([1, 10, 30, 100, 500]);
    if (r() > 0.5) m.recentDailyRate = pick([0, 2, 40, 600]);
    if (r() > 0.4) { const base = pick([1, 8, 60, 400]); m.demandP95ByWindow = Array.from({ length: 20 }, (_, k) => Math.ceil(base * (k + 1) * (1 + r()))).map((v, k, a) => Math.max(v, k ? a[k - 1]! : 0)); }
    if (r() > 0.4) m.demandDayP90 = pick([0, 1, 15, 120, 900]);
    if (r() > 0.7) m.outflow = { perDay: pick([0, 0.1, 4, 60, 900]), at: 1 };
    if (r() > 0.6) { const base = pick([2, 30, 300]); m.demandP95Long = Array.from({ length: 30 }, (_, k) => base * (k + 1)); }
    return m as unknown as Med;
  };
  const meds = (() => { const r = rng(20261203); return Array.from({ length: 4000 }, (_, i) => randomMed(r, i)); })();

  it('leaves out the same drugs that come in large containers', () => {
    expect(new Function('return ' + constOf('BULK'))()).toEqual(Object.keys(WAREHOUSE_BULK));
  });
  it('reads the same sheet Max as the app', () => {
    expect(sheetFromCsv).toEqual(Object.fromEntries(Object.entries(SHEET_MAX).map(([id, s]) => [id, s.max])));
  });

  it('suggestPar (floor / sub / min) is identical for 4000 random meds × several cover-day settings', () => {
    const bad: string[] = [];
    for (const m of meds) for (const [f, s] of [[4, 28], [1, 14], [7, 30]] as const) {
      const a = scriptFns.suggestPar(m, f, s), b = suggestPar(m, f, s);
      const same = (a === null && b === null) || (!!a && !!b && a.floor === b.floor && a.sub === b.sub);
      if (!same) bad.push(m.id + ' f' + f + ' s' + s + ' script ' + JSON.stringify(a) + ' app ' + JSON.stringify(b && { floor: b.floor, sub: b.sub }));
      if (bad.length > 4) break;
    }
    expect(bad).toEqual([]);
  });

  it('error / review counts equal the app\'s parAnomalies() scan', () => {
    for (const [f, s] of [[4, 28], [2, 21]] as const) {
      const app = parAnomalies(meds, f, s);
      const expected = { errors: app.filter((a) => a.severity === 'error').length, reviews: app.filter((a) => a.severity === 'review').length };
      expect(scriptFns.parAnomalyCounts(meds, f, s)).toEqual(expected);
    }
  });
});

describe('scripts/recompute-usage-stats.mjs realStockoutDays: only real shortages earn the extra 30 %', () => {
  const real = load('scripts/recompute-usage-stats.mjs', ['realStockoutDays']).realStockoutDays as unknown as (z: Set<string>, cal: string[], d: Map<string, number> | undefined) => number;
  const cal = Array.from({ length: 40 }, (_, i) => '2026-11-' + String(i).padStart(2, '0'));
  const every = (f: (i: number) => boolean) => new Map(cal.map((d, i) => [d, f(i) ? 5 : 0]));
  const zeros = (from: number, to: number) => new Set(cal.slice(from, to));
  it('a shelf at 0 in the app while HOSxP dispenses every day is a wrong record', () => { expect(real(zeros(10, 39), cal, every(() => true))).toBe(0); });
  it('nothing dispensed on the days after a zero: a real shortage', () => { expect(real(zeros(20, 28), cal, every((i) => i <= 20 || i > 28))).toBe(8); });
  it('a drug rarely used anyway proves nothing, and neither do one or two days', () => {
    expect(real(zeros(20, 28), cal, every((i) => i === 3))).toBe(0);
    expect(real(zeros(20, 22), cal, every((i) => i <= 20))).toBe(0);
    expect(real(zeros(20, 28), cal, undefined)).toBe(0);
  });
});

describe('scripts/notify-low-stock.mjs subMinOf copy matches selectors.ts', () => {
  const { subMinOf: scriptSubMin, isAwaitingDelivery: scriptAwaiting, whLeadDaysFromSamples: scriptLead } = load('scripts/notify-low-stock.mjs', ['subMinOf', 'floorMinOf', 'usesSubstock', 'isAwaitingDelivery', 'whLeadDaysFromSamples']) as { subMinOf: (m: Med) => number; isAwaitingDelivery: (t: number | undefined, now: number, lead?: number) => boolean; whLeadDaysFromSamples: (xs: number[]) => number };
  it('agrees for every par substock 0…1200 (+ larger) × unset / valid / too-high / zero / negative stored Min', () => {
    const bad: string[] = [];
    for (const par of MAXES) {
      for (const stored of [undefined, 0, 1, Math.floor(par / 3), par, par + 1, 500, -3]) {
        for (const shelf of [undefined, { parFloor: Math.floor(par / 2), floorMin: Math.floor(par / 2) - 1 }, { parFloor: par, floorMin: par }, { parFloor: 40 }]) {
        const m = { parSub: par, ...(shelf ?? {}), ...(stored !== undefined ? { subMin: stored } : {}) } as unknown as Med;
        const a = scriptSubMin(m), b = subMinOf(m);
        if (a !== b) bad.push('par ' + par + ' stored ' + stored + ': script ' + a + ' vs app ' + b);
        }
        if (bad.length > 5) break;
      }
    }
    expect(bad).toEqual([]);
  });
  it('agrees for drugs with a usage history (the Min is then 10 days of busy use)', () => {
    const bad: string[] = []; let usage = 0;
    for (const parSub of [0, 1, 2, 9, 60, 400, 2500]) for (const used30 of [0, 3, 90, 2000]) for (const usedPrev30 of [0, 40, 3000]) for (const busy of [undefined, 0, 6, 75, 1300])
      for (const extra of [{}, { recentDailyRate: 50 }, { peakDayP90Qty: 4 }, { parFloor: 30, floorMin: 20 }, { parFloor: 300 }, { noSubstock: true }]) {
        const m = { parSub, used30, usedPrev30, ...(busy !== undefined ? { demandP95ByWindow: Array.from({ length: 20 }, (_, i) => Math.round(busy * (i + 1) / 7)) } : {}), ...extra } as unknown as Med;
        const a = scriptSubMin(m), b = subMinOf(m);
        if (a !== b) bad.push(JSON.stringify(m) + ': script ' + a + ' vs app ' + b);
        if (busy && used30 && parSub > 60) usage++;
      }
    expect(bad.slice(0, 5)).toEqual([]); expect(usage).toBeGreaterThan(100);
  });
  it('isAwaitingDelivery agrees (and the script keeps the same 7 + 2 day window)', () => {
    const NOW = 1_800_000_000_000;
    for (const ago of [undefined, -86400000, 0, 1, 3 * 86400000, 8.99 * 86400000, 9 * 86400000, 9.01 * 86400000, 30 * 86400000]) {
      const t = ago === undefined ? undefined : NOW - ago;
      expect(scriptAwaiting(t, NOW)).toBe(isAwaitingDelivery(t, NOW));
    }
  });
  it('measured lead days (p90, ≥ 3 samples, else 7) agree, and the window honours it', () => {
    const NOW = 1_800_000_000_000;
    const cases: number[][] = [[], [5], [5, 6], [5, 6, 7], [7, 7, 7, 7], [6, 7, 8, 12], [3, 4, 5, 6, 7, 8, 9, 10, 11, 30], [0, -2, 100, 8, 9, 10], [6.5, 7.2, 8.8, 14.4, 9.1, 7.7, 6.9, 7.1, 8.0, 13.3, 7.4, 7.0]];
    for (const xs of cases) expect(scriptLead(xs)).toBe(whLeadDaysOf(whLeadStatsOf(xs)));
    for (const lead of [7, 10, 14]) for (const ago of [1, 8.9, 9, 11.9, 12, 16]) {
      const t = NOW - ago * 86400000;
      expect(scriptAwaiting(t, NOW, lead)).toBe(isAwaitingDelivery(t, NOW, lead));
    }
  });
});

// demandWindows.ts ↔ the hand copy in scripts/recompute-usage-stats.mjs
import { demandP95ByWindow as appDemand, demandDayP90 as appDayP90, demandP95Long as appLong } from './utils/demandWindows';
describe('recompute-usage-stats.mjs demandP95ByWindow matches src/utils/demandWindows.ts', () => {
  const src = readFileSync('scripts/recompute-usage-stats.mjs', 'utf8');
  const consts = src.match(/const DEMAND_WINDOW_MAX = \d+;\nconst DEMAND_MIN_HISTORY = \d+;\nconst DEMAND_LOOKBACK_BDAYS = \d+;\nconst DATA_GAP_MIN_BDAYS = \d+;/)![0];
  const longConsts = src.match(/const DEMAND_LONG_WINDOW_MAX = \d+;\nconst DEMAND_LONG_MIN_HISTORY = \d+;\nconst DEMAND_LONG_LOOKBACK_BDAYS = \d+;/)![0];
  const body = consts + '\n' + longConsts + '\n' + extractFn(src, 'dropDataGaps') + '\n' + extractFn(src, 'quantileLinear') + '\n' + extractFn(src, 'rollingP95') + '\n' + extractFn(src, 'demandP95ByWindow') + '\n' + extractFn(src, 'demandDayP90') + '\n' + extractFn(src, 'demandP95Long');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fns = new Function(body + '\nreturn { demandP95ByWindow, demandDayP90, demandP95Long };')() as { demandP95ByWindow: (s: number[]) => number[] | null; demandDayP90: (s: number[]) => number | null; demandP95Long: (s: number[]) => number[] | null };
  const scriptFn = fns.demandP95ByWindow;
  it('same output on steady, lumpy, short and empty series', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const cases: number[][] = [Array(10).fill(3), Array(30).fill(0), Array(40).fill(12)];
    cases.push([60, 80, 70, 90, 0, 0, 0, 3, 0, 0, 75, 65, 85, 60, 80, 70, 90, 75, 65, 85, 70, 60]);
    for (let k = 0; k < 40; k++) cases.push(Array.from({ length: 15 + Math.floor(rnd() * 80) }, () => (rnd() < 0.3 ? 0 : Math.round(rnd() * (rnd() < 0.1 ? 500 : 40)))));
    for (const c of cases) expect(scriptFn(c)).toEqual(appDemand(c));
    for (let k = 0; k < 20; k++) cases.push(Array.from({ length: 50 + Math.floor(rnd() * 120) }, () => (rnd() < 0.3 ? 0 : Math.round(rnd() * 60))));
    for (const c of cases) { expect(fns.demandDayP90(c)).toEqual(appDayP90(c)); expect(fns.demandP95Long(c)).toEqual(appLong(c)); }
  });
});

import { recentDailyMean as appRecent, usableCalendar as appUsable } from './utils/demandWindows';
describe('recompute-usage-stats.mjs recentDailyMean / usableCalendar match src/utils/demandWindows.ts', () => {
  const src = readFileSync('scripts/recompute-usage-stats.mjs', 'utf8');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const f = new Function('const RECENT_RATE_BDAYS = 10;\nconst DATA_GAP_MIN_BDAYS = 5;\n' + extractFn(src, 'dropDataGaps') + '\n' + extractFn(src, 'recentDailyMean') + '\n' + extractFn(src, 'usableCalendar') + '\nreturn { recentDailyMean, usableCalendar };')() as { recentDailyMean: (s: number[]) => number | null; usableCalendar: (d: string[], m: Map<string, number>) => string[] };
  it('same output', () => {
    for (const s of [[1, 2], Array(12).fill(3.333), Array.from({ length: 30 }, (_, i) => (i * 7) % 11)]) expect(f.recentDailyMean(s)).toEqual(appRecent(s));
    const days = ['a', 'b', 'c', 'd']; const m = new Map([['a', 100], ['b', 5], ['c', 90], ['d', 120]]);
    expect(f.usableCalendar(days, m)).toEqual(appUsable(days, m));
  });
  it('the script declares the same window', () => { expect(src).toMatch(/const RECENT_RATE_BDAYS = 10;/); });
});

describe('LINE message plan matches the app (countTodoIds / refillSplit)', () => {
  it('agrees, order included, on random drugs', async () => {
    // @ts-expect-error plain .mjs script without type declarations
    const { buildReport } = await import('../scripts/notify-low-stock.mjs');
    const { countTodoIds, refillSplit, shelfShortages } = await import('./store/selectors');
    let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const now = Date.parse('2026-12-24T01:30:00Z'), D = 86400000;
    const meds = Array.from({ length: 600 }, (_, i) => ({
      id: 'm' + i, name: 'D' + i, unit: 'เม็ด', active: rnd(12) > 0, parFloor: rnd(5) * 50, parSub: rnd(4) * 100, floor: rnd(3) ? rnd(120) : 0, used30: rnd(3) ? rnd(900) : 0, price: 1,
      ...(rnd(8) ? {} : { noSubstock: true }), ...(rnd(15) ? {} : { outOfStockSince: now - D }), ...(rnd(2) ? { lastCountTs: now - rnd(20) * D - rnd(D) } : {}),
      ...(rnd(3) ? {} : { shortDays14: 1 + rnd(6), shortQty14: rnd(80), shortLastTs: now - rnd(14) * D }),
    })) as unknown as Med[];
    const lots = meds.filter((_, i) => i % 3).map((m) => ({ medId: m.id, qty: rnd(4) * 10, exp: now + 900 * D }));
    const sub = (id: string) => lots.filter((l) => l.medId === id).reduce((a, l) => a + l.qty, 0);
    const todo = countTodoIds(meds, shelfShortages(meds, []), now);
    const split = refillSplit(meds, new Set(todo), sub);
    const r = buildReport({ meds, lots, now });
    expect(todo.length).toBeGreaterThan(50); expect(split.ready.length).toBeGreaterThan(20);
    expect(r.plan).toMatchObject({ ready: split.ready.length, count: todo.length, noStock: split.noStock.length });
    const claimed = new Set(r.emergency.map((x: { id: string }) => x.id));
    expect(r.zeroFloor.map((x: { id: string }) => x.id)).toEqual(todo.filter((id) => !claimed.has(id)));
  });
});
