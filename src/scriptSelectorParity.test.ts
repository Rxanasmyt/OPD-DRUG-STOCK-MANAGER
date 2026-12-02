// notify-low-stock.mjs and collect-daily-metrics.mjs keep HAND-WRITTEN copies of selectors.ts's floorMinOf / halfOfMaxRounded (they run outside the Vite build and
// cannot import TS). If the app's formula changes and a copy is forgotten, LINE would announce "ต่ำกว่า Min" for drugs the app itself does not consider low (or the
// reverse). This pulls the copies' source straight out of the scripts and sweeps a wide range of Max / Min values against the real selector.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { floorMinOf, halfOfMaxRounded, isOnStockHold, usesSubstock } from './store/selectors';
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
