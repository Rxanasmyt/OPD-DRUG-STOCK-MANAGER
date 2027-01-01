// @vitest-environment node
// scripts/auto-par.mjs against an in-memory Firestore: the nightly job writes to live drugs with nobody watching.
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';

// the shared test setup clears browser storage after every test; esbuild only runs outside jsdom
for (const k of ['localStorage', 'sessionStorage']) if (!(k in globalThis)) (globalThis as unknown as Record<string, unknown>)[k] = { clear: () => undefined };

type Doc = Record<string, unknown>;
function fakeDb(meds: Record<string, Doc>, settings: Doc) {
  const store: Record<string, Record<string, Doc>> = { meds: structuredClone(meds), meta: { settings: { ...settings } }, parAdjustments: {}, auditLog: {} };
  let n = 0;
  const ref = (c: string, id: string) => ({
    c, id,
    get: async () => ({ exists: !!store[c]![id], data: () => store[c]![id] }),
    set: async (d: Doc) => { store[c]![id] = { ...store[c]![id], ...d }; },
  });
  const db = {
    collection: (c: string) => ({ doc: (id = 'auto' + n++) => ref(c, id), get: async () => ({ docs: Object.entries(store[c]!).map(([id, d]) => ({ id, data: () => d })) }), add: async (d: Doc) => { store[c]!['auto' + n++] = d; } }),
    batch: () => {
      const ops: (() => void)[] = [];
      return { update: (r: { c: string; id: string }, d: Doc) => ops.push(() => { store[r.c]![r.id] = { ...store[r.c]![r.id], ...d }; }), set: (r: { c: string; id: string }, d: Doc) => ops.push(() => { store[r.c]![r.id] = d; }), commit: async () => ops.forEach((f) => f()) };
    },
  };
  return { db, store };
}
const NOW = Date.parse('2026-12-28T00:30:00+07:00');
const DAYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
const used = { name: 'A', active: true, floor: 0, volatility: 1, used30: 240, usedPrev30: 240, dispenseDays30: 20, demandP95ByWindow: Array.from({ length: 20 }, (_, i) => 12 * (i + 1)) };
const meds = { a: { ...used, parFloor: 20, floorMin: 10, parSub: 150, category: 'c' }, locked: { ...used, name: 'B', parFloor: 20, floorMin: 10, parSub: 150, parLocked: true }, idle: { ...used, name: 'C', used30: 0, parFloor: 5, parSub: 9 } };
const settings = { parFloorCoverDays: 3, parSubCoverDays: 24 };
const load = async () => (await import(/* @vite-ignore */ process.cwd() + '/scripts/auto-par.mjs')) as { runAutoPar: (db: unknown, days: string[], lead: number | null, now: number) => Promise<string> };

describe('scripts/par-model.mjs', () => {
  const D0 = Date.parse('2026-10-01T00:00:00Z');
  const weekdays = Array.from({ length: 84 }, (_, i) => new Date(D0 + i * 86400000)).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10));
  const perDay = new Map([['name:A', new Map(weekdays.map((d) => [d, 12]))], ['name:B', new Map(weekdays.map((d) => [d, 3]))]]);
  const run = async (db: unknown, m: Record<string, Doc>, now: number) => ((await import(/* @vite-ignore */ process.cwd() + '/scripts/par-model.mjs')) as { runParModel: (...a: unknown[]) => Promise<string> })
    .runParModel(db, Object.entries(m).map(([id, d]) => ({ med: { ...d, id }, key: 'name:' + String(d.name) })), perDay, null, now, 'DELETED');
  it('writes a forecast per used drug and how the model did, nothing the second night, and clears a drug that has none any more', async () => {
    const { db, store } = fakeDb({ ...meds, idle: { ...meds.idle, name: 'Z', parForecast: { cls: 'C', max: [1] } } }, settings);
    const line = await run(db, store.meds!, NOW);
    const f = store.meds!.a!.parForecast as { min: number; max: number[]; cycle: { w: number; need: number } };
    expect(f.min).toBeGreaterThanOrEqual(24); expect(f.max[2]).toBeGreaterThanOrEqual(36); expect(f.cycle.w).toBe(17); expect(f.cycle.need).toBeGreaterThanOrEqual(204);
    expect(store.meds!.idle!.parForecast).toBe('DELETED'); expect(store.meta!.settings).toMatchObject({ ...settings, parModel: { at: NOW, drugs: 2 } });
    expect(line).toContain('3 written'); expect(line).not.toMatch(/\bA\b|[ก-๙]/);
    // Firestore returns map keys in its own order
    delete store.meds!.idle!.parForecast;
    for (const m of Object.values(store.meds!)) if (m.parForecast) m.parForecast = Object.fromEntries(Object.entries(m.parForecast as Doc).reverse());
    expect(await run(db, store.meds!, NOW + 86400000)).toContain('0 written');
  }, 30000);
  it('the weekly update then sizes Min/Max from it', async () => {
    const { runAutoPar } = await load(); const { db, store } = fakeDb({ ...meds, a: { ...meds.a, parFloor: 40 } }, settings);
    await run(db, store.meds!, NOW); await runAutoPar(db, DAYS, null, NOW);
    const { suggestPar } = await import('./store/selectors');
    expect(suggestPar({ ...store.meds!.a, id: 'a' } as never, 3, 24)).toMatchObject({ floor: store.meds!.a!.parFloor, sub: store.meds!.a!.parSub });
    expect(store.meds!.locked!.parFloor).toBe(20);
  }, 30000);
});

describe('scripts/par-history.mjs', () => {
  const weekdays = Array.from({ length: 28 }, (_, i) => new Date(Date.parse('2026-11-30T00:00:00Z') + i * 86400000)).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10));
  const perDay = new Map([['name:A', new Map(weekdays.map((d) => [d, 10]))]]), drugs = [{ med: { ...meds.a, id: 'a', price: 2 }, key: 'name:A' }];
  const run = async (db: unknown, now: number) => ((await import(/* @vite-ignore */ process.cwd() + '/scripts/par-history.mjs')) as { runParHistory: (...a: unknown[]) => Promise<string> }).runParHistory(db, drugs, perDay, null, now);
  it('works the past weeks out from the change records once, then adds to them from what it remembers', async () => {
    const { db, store } = fakeDb({ a: { ...meds.a, parFloor: 60, parSub: 150 } }, { ...settings, parFloorCoverDays: 4 });
    store.parAdjustments!.r1 = { medId: 'a', adjustedAt: Date.parse('2026-12-08T10:00:00+07:00'), beforeFloor: 20, beforeSub: 90, afterFloor: 60, afterSub: 150 };
    const line = await run(db, NOW), weeks = () => JSON.parse(store.meta!.parHistory!.weeks as string) as { w: string; shelf: [number, number] }[];
    expect(weeks().map((k) => [k.w, k.shelf[0], k.shelf[1] > 0])).toEqual([['2026-11-30', 0, true], ['2026-12-07', 0, true], ['2026-12-14', expect.any(Number), true], ['2026-12-21', expect.any(Number), true], ['2026-12-28', 0, false]]);
    expect(weeks()[2]!.shelf[0]).toBe(weeks()[2]!.shelf[1]); expect(line).toBe('✓ Min/Max history: 5 week(s), the latest with figures: shelf Max enough for 100 %.');
    // the next night neither the change records nor the drugs are read, and nothing is written when nothing is new
    const before = store.meta!.parHistory; const real = db.collection; (db as { collection: unknown }).collection = (c: string) => { if (c !== 'meta') throw new Error('read ' + c); return real(c); };
    await run(db, NOW + 86400000); expect(store.meta!.parHistory).toBe(before);
  }, 30000);
  it('takes what the weekly update has just set', async () => {
    const { db, store } = fakeDb({ a: { ...meds.a, parFloor: 60, parSub: 150 } }, settings);
    await run(db, NOW); store.meds!.a!.parFloor = 77; store.meta!.settings!.autoParLast = { at: NOW + 5 };
    await run(db, NOW + 5); expect((JSON.parse(store.meta!.parHistory!.max as string) as Record<string, Record<string, number[]>>)['2026-12-28']!.a).toEqual([77, 150]);
  }, 30000);
});

describe('scripts/auto-par.mjs', () => {
  it('is what the nightly job calls', () => { expect(existsSync('scripts/auto-par.mjs')).toBe(true); });
  it('raises what is short, leaves locked and unused drugs, records before/after, then rests until next week', async () => {
    const { runAutoPar } = await load(); const { db, store } = fakeDb(meds, settings);
    const line = await runAutoPar(db, DAYS, null, NOW);
    const a = store.meds!.a as { parFloor: number; floorMin: number; parSub: number };
    expect(a.parFloor).toBeGreaterThan(30); expect(a.parSub).toBeGreaterThan(200); expect(a.floorMin).toBeLessThan(a.parFloor);
    expect(store.meds!.locked).toEqual(meds.locked); expect(store.meds!.idle).toEqual(meds.idle);
    const recs = Object.values(store.parAdjustments!);
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ medId: 'a', beforeFloor: 20, beforeMin: 10, beforeSub: 150, afterFloor: a.parFloor, afterMin: a.floorMin, afterSub: a.parSub, adjustedAt: NOW, adjustedBy: 'ระบบอัตโนมัติ' });
    expect(store.meta!.settings).toMatchObject({ autoParAt: NOW, autoParLast: { at: NOW, changed: 1, up: 1, down: 0 }, parFloorCoverDays: 3 });
    expect(Object.values(store.auditLog!)).toHaveLength(1);
    expect(line).not.toMatch(/\bA\b|[ก-๙]/); // the job's log is public: counts only
    const before = structuredClone(store);
    expect(await runAutoPar(db, DAYS, null, NOW + 86400000)).toContain('already done');
    expect(store).toEqual(before);
  }, 30000);
  it('changes nothing when switched off, or when HOSxP days are missing (and says why, and tries again)', async () => {
    const { runAutoPar } = await load();
    const off = fakeDb(meds, { ...settings, autoPar: false });
    await runAutoPar(off.db, DAYS, null, NOW); expect(off.store.meds).toEqual(meds); expect(off.store.meta!.settings).toEqual({ ...settings, autoPar: false });
    const gap = fakeDb(meds, settings);
    await runAutoPar(gap.db, DAYS.slice(0, 5), null, NOW);
    expect(gap.store.meds).toEqual(meds);
    expect((gap.store.meta!.settings!.autoParLast as { problem: string }).problem).toContain('5 จาก 10');
    expect(gap.store.meta!.settings!.autoParAt).toBeUndefined();
    await runAutoPar(gap.db, DAYS, null, NOW + 86400000);
    expect((gap.store.meta!.settings!.autoParLast as { changed: number }).changed).toBe(1);
  }, 30000);
});

describe('the substock outflow is worked out every night', () => {
  it('writes the refill rate of a drug with a substock, nothing for a shelf-only one, nothing the second night', async () => {
    const { db, store } = fakeDb({ a: { ...meds.a }, direct: { ...meds.a, noSubstock: true } }, settings);
    const rows = ['a', 'direct'].flatMap((medId) => [40, 30, 20, 10].map((d) => ({ id: medId + d, type: 'transfer_to_floor', medId, qty: 100, ts: NOW - d * 86400000 })));
    const { runOutflow } = (await import(/* @vite-ignore */ process.cwd() + '/scripts/par-model.mjs')) as { runOutflow: (...a: unknown[]) => Promise<string> };
    const list = () => Object.entries(store.meds!).map(([id, d]) => ({ ...d, id }));
    const line = await runOutflow(db, list(), rows, NOW, 'DELETED');
    expect(store.meds!.a!.outflow).toEqual({ perDay: 10, at: NOW - 10 * 86400000 }); expect(store.meds!.direct!.outflow).toBeUndefined();
    expect(line).toContain('1 written'); expect(line).not.toMatch(/[ก-๙]/);
    expect(await runOutflow(db, list(), rows, NOW + 86400000, 'DELETED')).toContain('0 written');
  }, 30000);
});
