import { describe, expect, it, vi } from 'vitest';
import { todayMinOr, withTodayMin } from './today-shelf-min.mjs';
import { runParModel } from './par-model.mjs';
import { buildReport } from './notify-low-stock.mjs';

vi.mock('./auto-par.mjs', () => ({ loadAppModule: (entry) => (entry.includes('selectors') ? import('../src/store/selectors') : entry.includes('dayPar') ? import('../src/utils/dayPar') : import('../src/utils/parModel')) }));

const wd = { p: [0.5, 0.5, 0.5, 3, 0.5], q: [10, 10, 10, 60, 10], cover: 4 };
const med = (o = {}) => ({ id: 'm1', name: 'ยาทดสอบ', unit: 'เม็ด', active: true, floor: 65, parFloor: 100, floorMin: 60, parSub: 0, used30: 400, volatility: 1, price: 1, parForecast: { min: 70, wd }, ...o });

describe("today's shelf Min in the server reports", () => {
  it('lists a drug on the eve of its clinic day and not the day after, like the refill screen', async () => {
    const low = async (iso) => { const now = Date.parse(iso + 'T03:00:00Z'); const meds = await withTodayMin([med()], now); return JSON.stringify(buildReport({ meds, lots: [{ medId: 'm1', qty: 900 }], now }).belowMin).includes('ยาทดสอบ'); };
    expect(await low('2026-11-11')).toBe(true);
    expect(await low('2026-11-13')).toBe(false);
  });
  it('leaves drugs without a profile untouched', async () => {
    const m = med({ parForecast: { min: 70 } });
    expect((await withTodayMin([m]))[0]).toBe(m);
    expect(todayMinOr(m, 60)).toBe(60);
  });
});

describe('nightly model', () => {
  it('stores the profile of a clinic-day drug, and rewrites the drug when the profile is gone', async () => {
    const perDay = new Map([['a', new Map()], ['b', new Map()]]), steady = new Map();
    for (let w = 0; w < 9; w++) for (let d = 0; d < 5; d++) { const iso = new Date(Date.UTC(2026, 7, 17 + w * 7 + d)).toISOString().slice(0, 10); perDay.get('a').set(iso, (d === 3 ? 60 : 10) + (w % 3)); perDay.get('b').set(iso, 20 + ((w * 5 + d) % 4)); steady.set(iso, 20 + ((w * 3 + d) % 4)); }
    const run = async (stored, days) => {
      const written = {};
      const db = { collection: (c) => ({ doc: (id) => (c === 'meta' ? { get: async () => ({ data: () => ({ parFloorCoverDays: 4, parSubCoverDays: 24 }) }), set: vi.fn() } : { id }) }), batch: () => ({ update: (r, v) => { written[r.id] = v.parForecast; }, commit: async () => {} }) };
      const line = await runParModel(db, ['a', 'b'].map((id) => ({ key: id, med: { id, price: 1, parForecast: stored[id] } })), days, 0, 1, null);
      return { written, line };
    };
    const first = await run({}, perDay);
    expect(first.written.a.wd).toMatchObject({ cover: 4 });
    expect(first.written.a.wd.p[3]).toBeGreaterThan(2);
    expect(first.written.b.wd).toBeUndefined();
    expect(first.line).toContain('1 by weekday');
    expect(Object.keys((await run(first.written, perDay)).written)).toEqual([]); // nothing new: nothing written
    const { wd: _w, ...plain } = (await run({}, new Map([['a', steady], ['b', perDay.get('b')]]))).written.a;
    expect(Object.keys((await run({ ...first.written, a: { ...plain, wd } }, new Map([['a', steady], ['b', perDay.get('b')]]))).written)).toContain('a');
  });
});
