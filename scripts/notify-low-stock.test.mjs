// Regression test for a real operational bug (audit finding): this script's hand-copied
// floorMinOf() trusted ANY stored `m.floorMin`, even one left stale ABOVE the med's own
// `parFloor` (Max) — a real, reachable data state the live app explicitly guards against (see
// src/store/selectors.ts's real floorMinOf(), and AppContext.tsx's applyOnePar/
// applyAllSuggested, which both re-derive a stale floorMin whenever a par suggestion would
// otherwise leave it above the new Max). Without the `m.floorMin <= m.parFloor` guard, a med
// sitting in that stale state would get broadcast as "ต่ำกว่า Min" over LINE to real staff even
// though the app itself (using the correct, lower Min) does not consider it low.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildReport, buildText, buildFlex, urgencyLevel } from './notify-low-stock.mjs';

delete process.env.GITHUB_ACTIONS; // several tests read the printed message, which is never printed inside Actions

vi.mock('firebase-admin/app', () => ({
  initializeApp: vi.fn(),
  cert: vi.fn((x) => x),
}));

// parFloor 60 with a stale floorMin of 90 left over from when parFloor was much higher (e.g.
// 180) — floorMin > parFloor is never plausible on its own, so the correct, live Min falls back
// to halfOfMaxRounded(60)=30 (same formula as selectors.ts). floor=40 sits ABOVE that real Min,
// so this med is not actually low — but is still below the stale floorMin=90.
const STALE_MIN_MED = {
  id: 'm1', name: 'ยาทดสอบ Min ค้าง', unit: 'เม็ด', active: true, noSubstock: true,
  parFloor: 60, floorMin: 90, floor: 40, parSub: 0,
};
// A genuinely low med (no stale floorMin) — must still be caught so the fix didn't break
// real detection.
const GENUINELY_LOW_MED = {
  id: 'm2', name: 'ยาทดสอบต่ำจริง', unit: 'เม็ด', active: true, noSubstock: true,
  parFloor: 60, floor: 5, parSub: 0,
};

function mockFirestoreWith(meds, advances) {
  vi.doMock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
      doc: (path) => ({ get: async () => ({ data: () => ({ expiryWarnDays: 30 }) }), set: async (d, o) => { globalThis.__stamps?.push([path, d, o]); } }),
      collection: (name) => {
        if (name === 'meds') return { get: async () => ({ docs: meds.map((m) => ({ id: m.id, data: () => m })) }) };
        if (name === 'lots') return { where: () => ({ get: async () => ({ docs: [] }) }) };
        if (name === 'floorLots') return { where: () => ({ get: async () => ({ docs: [] }) }) };
        if (name === 'advances' && advances) return { where: () => ({ get: async () => ({ docs: advances.map((a) => ({ id: a.id, data: () => a })) }) }) };
        throw new Error('unexpected collection: ' + name);
      },
    }),
  }));
}

describe('notify-low-stock — stale floorMin (Min above Max) regression', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'opd-drug-stock' });
    process.argv = ['node', 'notify-low-stock.mjs', '--dry-run'];
  });

  it('does not flag a med whose stored floorMin is stale/above parFloor as below Min', async () => {
    mockFirestoreWith([STALE_MIN_MED]);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();

    // Without the fix, floor=40 < stale floorMin=50 would be (wrongly) flagged "ต่ำกว่า Min".
    // With the fix, the real Min is halfOfMaxRounded(60)=30, and floor=40 is not below that.
    // (This no-substock fixture is below its parFloor, so it may still appear in the separate
    // "ควรเบิกจากคลังใหญ่" section — what matters here is that it is NOT flagged below Min.)
    expect(logSpy.mock.calls.some((c) => String(c[0]).includes('🔴 ต่ำกว่า Min'))).toBe(false);
    logSpy.mockRestore();
  });

  it('still flags a genuinely low med (no stale floorMin) as below Min', async () => {
    mockFirestoreWith([GENUINELY_LOW_MED]);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();

    const printed = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(printed).toContain('🔴 ต่ำกว่า Min');
    expect(printed).toContain(GENUINELY_LOW_MED.name);
    logSpy.mockRestore();
  });

  it('never lists a med flagged "ยาขาดชั่วคราว" (stock hold), matching the app\'s own low-stock lists', async () => {
    mockFirestoreWith([{ ...GENUINELY_LOW_MED, outOfStockSince: Date.now() }]);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();
    expect(logSpy.mock.calls.some((c) => String(c[0]).includes('Nothing below par today'))).toBe(true);
    logSpy.mockRestore();
  });

  it('judges a no-substock med against parFloor for the warehouse-request section, like needsWarehouseRequest()', async () => {
    // floor 40 is above its Min (30) so not "below Min", but below parFloor 60 -> needs requesting.
    mockFirestoreWith([{ ...STALE_MIN_MED, floorMin: undefined }]);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();
    const printed = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(printed).toContain('ควรเบิกจากคลังใหญ่');
    expect(printed).not.toContain('🔴 ต่ำกว่า Min');
    logSpy.mockRestore();
  });
});

describe('notify-low-stock — MOPH Notify channel', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'opd-drug-stock' });
    process.argv = ['node', 'notify-low-stock.mjs'];
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck';
    process.env.MOPH_NOTIFY_SECRET_KEY = 'sk';
  });

  it('posts the text message to the MOPH endpoint with client-key/secret-key headers', async () => {
    mockFirestoreWith([GENUINELY_LOW_MED]);
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message":"Success","message_code":200}' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://morpromt2f.moph.go.th/api/notify/send');
    expect(init.headers['client-key']).toBe('ck');
    expect(init.headers['secret-key']).toBe('sk');
    const body = JSON.parse(init.body);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].type).toBe('flex');
    expect(body.messages[0].altText).toContain('แจ้งเตือนสต็อกยา');
    expect(JSON.stringify(body.messages[0])).toContain(GENUINELY_LOW_MED.name);
    vi.unstubAllGlobals();
  });

  it('a loan that must go back is sent even on a day with nothing low, as a card of its own', async () => {
    mockFirestoreWith([{ ...GENUINELY_LOW_MED, floor: 60 }], [{ id: 'a', open: true, lender: 'รพ.สมมติ', medId: 'm2', qty: 10, settled: 0, due: new Date(Date.now() + 7 * 3600000 - 3 * 86400000).toISOString().slice(0, 10) }]);
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message":"Success","message_code":200}' }));
    vi.stubGlobal('fetch', fetchMock); vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs'); await main();
    expect(fetchMock).toHaveBeenCalledTimes(1); const { messages } = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(messages).toHaveLength(1); expect(JSON.stringify(messages[0])).toContain('รพ.สมมติ — 1 รายการ · เลยกำหนด 3 วัน');
    vi.unstubAllGlobals();
  });

  it('treats message_code 401 in the body as a failure even when HTTP is 200', async () => {
    mockFirestoreWith([GENUINELY_LOW_MED]);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message":"Unauthorized","message_code":401}' })));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await expect(main()).rejects.toThrow(/MOPH Notify failed/);
    vi.unstubAllGlobals();
  });

  it('a failing MOPH channel does not stop the LINE OA channel from sending', async () => {
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'tok';
    mockFirestoreWith([GENUINELY_LOW_MED]);
    const fetchMock = vi.fn(async (url) => String(url).includes('moph')
      ? { ok: false, status: 500, text: async () => 'boom' }
      : { ok: true, status: 200, text: async () => '{}' });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await expect(main()).rejects.toThrow(/1 notification channel/);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('api.line.me'))).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('notify-low-stock — report sections', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const base = { active: true, unit: 'เม็ด', parFloor: 100, parSub: 0, noSubstock: true };
  const meds = [
    { ...base, id: 'z', name: 'ZERO DRUG', floor: 0 },
    { ...base, id: 'zc', name: 'ZERO COUNTED TODAY', floor: 0, lastCountTs: NOW - 3600000 },
    { ...base, id: 'ok', name: 'OK DRUG', floor: 80 },
  ];
  const lots = [
    { id: 'a', medId: 'ok', qty: 5, lotNo: 'L1', exp: NOW + 10 * 86400000 },
    { id: 'b', medId: 'ok', qty: 5, lotNo: 'L2', exp: NOW + 200 * 86400000 },
    { id: 'c', medId: 'ok', qty: 7, lotNo: 'ปรับยอด (นับสต็อก)', exp: NOW + 100 * 365 * 86400000 },
    { id: 'd', medId: 'ok', qty: 0, lotNo: 'L0', exp: NOW + 1 * 86400000 },
  ];
  const r = buildReport({ meds, lots, expiryWarnDays: 30, now: NOW });

  it('lists a zero-floor med that was not counted today, and skips one counted today', () => {
    expect(r.zeroFloor.map((x) => x.name)).toEqual(['ZERO DRUG']);
  });
  it('does not repeat a zero-floor med under "ต่ำกว่า Min"', () => {
    expect(r.belowMin.map((x) => x.name)).not.toContain('ZERO DRUG');
  });
  it('lists only real lots expiring inside the warn window (not far-dated, empty, or placeholder lots)', () => {
    expect(r.expiring).toHaveLength(1);
    expect(r.expiring[0]).toMatchObject({ lotNo: 'L1', days: 10 });
  });
  it('also warns about the shelf lots of a drug without substock (received straight onto the shelf), and only of those', () => {
    const shelf = [{ id: 's1', medId: 'own', qty: 3, lotNo: 'S1', exp: NOW + 5 * 86400000 }, { id: 's2', medId: 'sub', qty: 4, lotNo: 'S2', exp: NOW + 5 * 86400000 }];
    const rep = buildReport({ meds: [...meds, { id: 'own', name: 'SHELF ONLY', unit: 'เม็ด', active: true, noSubstock: true, floor: 9, parFloor: 5, parSub: 0 }, { ...base, id: 'sub', name: 'WITH SUBSTOCK', floor: 90, noSubstock: false }], lots, floorLots: shelf, expiryWarnDays: 30, now: NOW });
    expect(rep.expiring.map((x) => x.lotNo)).toEqual(['S1', 'L1']);
  });
  it('text and flex both carry every section and the app link', () => {
    const label = 'วันพุธ';
    const text = buildText(r, label);
    expect(text).toContain('ควรนับก่อน — ยอดบนชั้นไม่น่าเชื่อ');
    expect(text).toContain('ใกล้หมดอายุ');
    const flex = buildFlex(r, label);
    expect(flex.type).toBe('flex');
    expect(JSON.stringify(flex)).toContain('ZERO DRUG');
    expect(flex.contents.type).toBe('carousel');
    const bubbles = flex.contents.contents;
    expect(bubbles.length).toBe(1 + 4); // summary + Min (the already-counted zero med) + zero + par + expiring
    expect(bubbles[0].footer.contents[0].action.uri).toContain('OPD-DRUG-STOCK-MANAGER');
    expect(bubbles.length).toBeLessThanOrEqual(12); // LINE carousel limit
  });
  it('is empty when nothing needs attention', () => {
    expect(buildReport({ meds: [{ ...base, id: 'ok', name: 'OK', floor: 100 }], lots: [], now: NOW }).empty).toBe(true);
  });
});

describe('notify-low-stock — flex payload stays within LINE limits', () => {
  it('caps rows per card and stays small even with hundreds of alerts', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ name: 'ยา ' + i, unit: 'เม็ด', cur: i % 7, ref: 50 }));
    const rep = { emergency: many.map((m) => ({ name: m.name, unit: m.unit, onHand: 5, cover: 2, level: urgencyLevel(2), needQty: 100 })), horizonDays: 14, belowMin: many, belowSubPar: many, zeroFloor: many.map((m) => ({ name: m.name, unit: m.unit })), expiring: many.map((m) => ({ ...m, lotNo: 'L', qty: 1, days: 3 })), expiryWarnDays: 30, empty: false };
    const flex = buildFlex(rep, 'วันนี้');
    expect(flex.contents.contents.length).toBe(6);
    const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
    expect(bytes(flex)).toBeLessThan(41000); // LINE: carousel ≤ 50 KB, each card ≤ 10 KB
    for (const b of flex.contents.contents) expect(bytes(b)).toBeLessThan(10000);
    expect((JSON.stringify(flex.contents.contents[2]).match(/ยา \d+/g) || []).length).toBeGreaterThanOrEqual(10); // short rows: at least ten drugs a card on the busiest day
    expect(flex.altText.length).toBeLessThanOrEqual(400);
  });
});

describe('notify-low-stock — emergency requisition (runs out before next delivery)', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const base = { active: true, unit: 'เม็ด', parFloor: 100, parSub: 1000, used30: 900, usedPrev30: 0 }; // 30/day
  const meds = [
    { ...base, id: 'a', name: 'RUNS OUT SOON', floor: 20 },        // 20 + 100 = 120 on hand → 4 days
    { ...base, id: 'b', name: 'PLENTY', floor: 100 },              // 100 + 900 = 1000 → 33 days
    { ...base, id: 'c', name: 'ON HOLD', floor: 0, outOfStockSince: NOW },
    { ...base, id: 'd', name: 'NO USAGE', floor: 0, used30: 0 },
  ];
  const lots = [{ medId: 'a', qty: 100, exp: NOW + 400 * 86400000 }, { medId: 'b', qty: 900, exp: NOW + 400 * 86400000 }];

  it('flags only drugs whose total on-hand runs out inside the horizon, soonest first', () => {
    const r = buildReport({ meds, lots, now: NOW, horizonDays: 7 });
    expect(r.emergency.map((e) => e.name)).toEqual(['RUNS OUT SOON']);
    expect(r.emergency[0].cover).toBe(4);
  });
  it('suggests a request quantity that covers horizon + lead time (at least up to par)', () => {
    const r = buildReport({ meds, lots, now: NOW, horizonDays: 7 });
    expect(r.emergency[0].needQty).toBe(Math.max(30 * 14 - 120, 1000 - 100)); // 900
  });
  it('a nearer next-delivery date shrinks the horizon', () => {
    expect(buildReport({ meds, lots, now: NOW, horizonDays: 3 }).emergency).toHaveLength(0);
  });
  it('an emergency drug is not repeated under "ต่ำกว่า par", and shows first in the flex carousel', () => {
    const r = buildReport({ meds, lots, now: NOW, horizonDays: 7 });
    expect(r.belowSubPar.map((x) => x.name)).not.toContain('RUNS OUT SOON');
    const flex = buildFlex(r, 'วันนี้');
    expect(JSON.stringify(flex.contents.contents[1])).toContain('เบิกฉุกเฉิน');
    expect(buildText(r, 'วันนี้')).toContain('🚨');
  });
});

describe('notify-low-stock — emergency urgency levels', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const mk = (id, name, onHand) => ({ id, name, active: true, unit: 'เม็ด', parFloor: 10, parSub: 0, noSubstock: true, used30: 300, usedPrev30: 0, floor: onHand }); // 10/day
  it('ladders by days of cover: ≤1 วิกฤต, 2–3 เร่งด่วนมาก, then เร่งด่วน until the delivery; lasting until it lands is not flagged', () => {
    const r = buildReport({ meds: [mk('a', 'D0', 5), mk('b', 'D2', 25), mk('c', 'D5', 55), mk('d', 'D6', 65), mk('f', 'D7', 70), mk('e', 'D9', 95)], lots: [], now: NOW });
    expect(r.horizonDays).toBe(7);
    expect(r.emergency.map((e) => [e.name, e.level.label])).toEqual([
      ['D0', 'วิกฤต'], ['D2', 'เร่งด่วนมาก'], ['D5', 'เร่งด่วน'], ['D6', 'เร่งด่วน'],
    ]); // D7 lasts exactly the 7 days until the delivery (EMERGENCY_SAFETY 1.0)
  });
  it('level labels appear in the text and the flex summary', () => {
    const r = buildReport({ meds: [mk('a', 'D0', 5), mk('b', 'D2', 25)], lots: [], now: NOW });
    expect(buildText(r, 'x')).toContain('วิกฤต');
    expect(JSON.stringify(buildFlex(r, 'x'))).toContain('เร่งด่วนมาก');
  });
});

describe('notify-low-stock — bug fixes found in review', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  it('two meds with the SAME name (e.g. OPD + IPD record) are told apart by id when de-duplicating sections', () => {
    const a = { id: 'opd', name: 'SAME NAME', active: true, unit: 'เม็ด', parFloor: 10, parSub: 0, noSubstock: true, used30: 300, floor: 5 };   // runs out → emergency
    const b = { id: 'ipd', name: 'SAME NAME', active: true, unit: 'เม็ด', parFloor: 100, parSub: 0, noSubstock: true, used30: 0, floor: 20 }; // below par, no usage
    const r = buildReport({ meds: [a, b], lots: [], now: NOW });
    expect(r.emergency.map((e) => e.id)).toEqual(['opd']);
    // the IPD record (below Min AND below par) lands in ONE card — Min, the more urgent — and still appears (it used to vanish: filtered out by the shared NAME)
    expect(r.belowMin.map((e) => e.id)).toEqual(['ipd']);
    expect(r.belowMin[0].also).toEqual(['ต่ำกว่า par']);
  });
  it('plain-text message never exceeds LINE\'s 5,000-character limit and keeps the app link', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ id: 'i' + i, name: 'ยาชื่อยาวมากมาย '.repeat(6) + i, unit: 'เม็ด', cur: 1, ref: 50 }));
    const rep = { emergency: [], horizonDays: 7, belowMin: many, belowSubPar: many, zeroFloor: many, expiring: [], expiryWarnDays: 30, empty: false };
    const text = buildText(rep, 'วันนี้');
    expect(text.length).toBeLessThanOrEqual(5000);
    expect(text).toContain('OPD-DRUG-STOCK-MANAGER');
  });
  it('flex: every emergency row has an accent stripe, level pill and a days number; summary has the level strip', () => {
    const med = { id: 'x', name: 'D2', active: true, unit: 'เม็ด', parFloor: 10, parSub: 0, noSubstock: true, used30: 300, floor: 25 };
    const flex = buildFlex(buildReport({ meds: [med], lots: [], now: NOW }), 'x');
    const s = JSON.stringify(flex);
    expect(s).toContain('เร่งด่วนมาก');
    expect(s).toContain('"cornerRadius":"20px"'); // the pill
    expect(JSON.stringify(flex.contents.contents[0])).toContain('"height":"8px"'); // level strip
  });
});

describe('notify-low-stock — stale usage statistics warning', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const med = { id: 'x', name: 'D2', active: true, unit: 'เม็ด', parFloor: 10, parSub: 0, noSubstock: true, used30: 300, floor: 25 };
  it('warns on the text and the summary card when the daily usage job has not run for > 3 days', () => {
    const rep = buildReport({ meds: [med], lots: [], now: NOW, usageStatsRecomputedAt: NOW - 6 * 86400000 });
    expect(rep.usageStaleDays).toBe(6);
    expect(buildText(rep, 'x')).toContain('ไม่ได้อัปเดตมา 6 วัน');
    expect(JSON.stringify(buildFlex(rep, 'x').contents.contents[0])).toContain('ไม่ได้อัปเดตมา 6 วัน');
  });
  it('is silent when fresh, and when the timestamp is unknown', () => {
    expect(buildText(buildReport({ meds: [med], lots: [], now: NOW, usageStatsRecomputedAt: NOW - 86400000 }), 'x')).not.toContain('ไม่ได้อัปเดต');
    expect(buildText(buildReport({ meds: [med], lots: [], now: NOW }), 'x')).not.toContain('ไม่ได้อัปเดต');
  });
});

describe('notify-low-stock — public Actions log', () => {
  it('prints counts but never a drug name when running in GitHub Actions', async () => {
    vi.resetModules();
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.argv = ['node', 'x', '--dry-run'];
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    mockFirestoreWith([GENUINELY_LOW_MED]);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { main } = await import('./notify-low-stock.mjs');
    await main();
    const printed = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(printed).toContain('not printed');
    expect(printed).not.toContain(GENUINELY_LOW_MED.name);
    logSpy.mockRestore(); vi.unstubAllEnvs();
  });
});

describe('notify-low-stock — แผนวันนี้', () => {
  const NOW = Date.parse('2026-12-24T01:30:00Z'); const D = 86400000;
  const base = { active: true, unit: 'เม็ด', parFloor: 100, floorMin: 50, parSub: 0, used30: 0 };
  const r = buildReport({ now: NOW, lots: ['ready', 'wrong', 'zero'].map((medId) => ({ medId, qty: 500, exp: NOW + 900 * D })), meds: [
    { ...base, id: 'ready', name: 'READY', floor: 10 },
    { ...base, id: 'wrong', name: 'WRONG', floor: 10, shortDays14: 3, shortQty14: 40, shortLastTs: NOW - D, lastCountTs: NOW - 5 * D },
    { ...base, id: 'zero', name: 'ZERO', floor: 0 },
    { ...base, id: 'confirmed', name: 'CONFIRMED ZERO', floor: 0, lastCountTs: NOW - 2 * D },
  ] });
  it('splits what is below Min into refill now / count first / nothing in substock', () => {
    expect(r.plan).toEqual({ ready: 1, count: 2, noStock: 1, emergency: 0, emergencyUnsure: 0 });
    expect(r.belowMin.map((x) => [x.id, x.ready])).toEqual([['ready', true], ['confirmed', false]]);
    expect(r.zeroFloor.map((x) => x.id)).toEqual(['wrong', 'zero']);
  });
  it('the message opens with the plan', () => {
    const t = buildText(r, 'x');
    expect(t.indexOf('แผนวันนี้')).toBeLessThan(t.indexOf('ต่ำกว่า Min'));
    expect(t).toContain('เติมหน้างานที่เติมได้เลย: 1 ตัว');
    expect(t).toContain('HOSxP จ่ายเกินยอดในแอป 3 วัน');
    expect(JSON.stringify(buildFlex(r, 'x'))).toContain('substock หมด รอเบิก');
  });
});

describe('notify-low-stock — one card per drug, HAD first', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const base = { active: true, unit: 'เม็ด', parFloor: 300, parSub: 0, noSubstock: true, used30: 300 }; // 10/day
  const meds = [
    { ...base, id: 'zero', name: 'ZERO', floor: 0 },                         // emergency (0 days) + zero + Min + par
    { ...base, id: 'soon', name: 'SOON', floor: 40 },                        // emergency (4 days) + Min + par
    { ...base, id: 'min', name: 'LOW ONLY', floor: 120, used30: 30 },        // Min + par (cover 40 days → not emergency)
    { ...base, id: 'par', name: 'PAR ONLY', floor: 200, floorMin: 100, used30: 30 },
    { ...base, id: 'had', name: 'HAD DRUG', floor: 130, used30: 30, had: true }, // Min + par, HAD
    { ...base, id: 'plain', name: 'PLAIN DRUG', floor: 125, used30: 30 },    // Min + par, not HAD
  ];
  const r = buildReport({ meds, lots: [], now: NOW });
  const idsOf = (k) => r[k].map((x) => x.id);

  it('every drug appears in exactly one of the four cards (the most urgent)', () => {
    const all = ['emergency', 'zeroFloor', 'belowMin', 'belowSubPar'].flatMap(idsOf);
    expect(new Set(all).size).toBe(all.length);
    expect(idsOf('emergency')).toEqual(['zero', 'soon']);
    expect(idsOf('zeroFloor')).toEqual([]); // ZERO is claimed by emergency
    expect(idsOf('belowSubPar')).toEqual(['par']);
  });
  it('the primary row says what else is wrong with the drug', () => {
    expect(r.emergency[0].also).toEqual(['ควรนับก่อน', 'ต่ำกว่า Min', 'ต่ำกว่า par']);
    expect(r.emergency[1].also).toEqual(['ต่ำกว่า Min', 'ต่ำกว่า par']);
    expect(buildText(r, 'x')).toContain('(+ควรนับก่อน, ต่ำกว่า Min, ต่ำกว่า par)');
  });
  it('high-alert (HAD) drugs are listed first within a card and marked', () => {
    expect(idsOf('belowMin')).toEqual(['had', 'min', 'plain']); // HAD first, then lowest stock relative to Min
    expect(buildText(r, 'x')).toContain('⚠HAD HAD DRUG');
    const flex = JSON.stringify(buildFlex(r, 'x'));
    expect(flex).toContain('⚠ HAD');
    expect(flex).toContain('ยังเข้าเกณฑ์:');
    expect(flex).toContain('"text":"นับก่อน"'); // short pill label
  });
  it('an emergency HAD drug sorts ahead of a non-HAD drug of the same urgency level', () => {
    const rep = buildReport({ meds: [
      { ...base, id: 'a', name: 'A', floor: 20 }, { ...base, id: 'b', name: 'B HAD', floor: 30, had: true },
    ], lots: [], now: NOW });
    expect(rep.emergency.map((e) => e.id)).toEqual(['b', 'a']); // both level 2 (2–3 days) → HAD first, then fewer days
  });
});

describe('notify-low-stock — shelf location and health stamp', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const base = { active: true, unit: 'เม็ด', parFloor: 300, parSub: 0, noSubstock: true, used30: 300 };
  const rep = buildReport({ meds: [
    { ...base, id: 'a', name: 'WITH BIN', floor: 20, bin: 'D1-3' },
    { ...base, id: 'b', name: 'SHARED', floor: 25, bin: 'A1', binIpd: 'B2', shared: true },
    { ...base, id: 'c', name: 'NO BIN', floor: 30 },
  ], lots: [{ medId: 'a', qty: 5, lotNo: 'L', exp: NOW + 3 * 86400000 }], now: NOW });

  it('every row carries the shelf code (a shared drug shows both sides; none → empty)', () => {
    const all = Object.fromEntries([...rep.emergency, ...rep.belowMin, ...rep.belowSubPar, ...rep.zeroFloor].map((r) => [r.id, r.bin]));
    expect(all).toMatchObject({ a: 'D1-3', b: 'A1/B2', c: '' });
    expect(rep.expiring[0].bin).toBe('D1-3');
  });
  it('the text shows [bin] after the name and the flex card shows a 📍 pill; nothing is printed for a drug without a bin', () => {
    const text = buildText(rep, 'x');
    expect(text).toContain('WITH BIN [D1-3]');
    expect(text).toContain('SHARED [A1/B2]');
    expect(text).not.toContain('NO BIN [');
    const flex = JSON.stringify(buildFlex(rep, 'x'));
    expect(flex).toContain('📍 D1-3');
    expect(flex).toContain('📍 A1/B2');
  });
  it('main() stamps meta/notifyStatus.stock: "nothing" on a clean day, "sent" after sending', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = JSON.stringify({ project_id: 'p' });
    process.env.MOPH_NOTIFY_CLIENT_KEY = 'ck'; process.env.MOPH_NOTIFY_SECRET_KEY = 'sk'; delete process.env.LINE_CHANNEL_ACCESS_TOKEN; delete process.env.TARGET_TIME_BKK;
    process.argv = ['node', 'x'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    globalThis.__stamps = [];
    vi.resetModules(); mockFirestoreWith([]);
    let { main } = await import('./notify-low-stock.mjs');
    await main();
    expect(globalThis.__stamps[0][1].stock).toMatchObject({ result: 'nothing' });
    globalThis.__stamps = [];
    vi.resetModules(); mockFirestoreWith([GENUINELY_LOW_MED]);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"message_code":200}' })));
    ({ main } = await import('./notify-low-stock.mjs'));
    await main();
    expect(globalThis.__stamps.at(-1)[1].stock).toMatchObject({ result: 'sent' });
    vi.unstubAllGlobals(); delete globalThis.__stamps;
  });
});

describe('category filter (admin picks e.g. เม็ด + ฉีด in the app)', () => {
  const med = (id, reqCategory, floor = 0) => ({ id, name: id, unit: 'หน่วย', active: true, floor, floorMin: 10, parFloor: 20, reqCategory });
  const meds = [med('tab1', 'tab'), med('inj1', 'injection'), med('liq1', 'liquid'), med('ext1', 'external'), med('none1', undefined)];
  it('null / empty / unknown / all five = no filter and no scope line', async () => {
    const { filterMedsByCategories } = await import('./notify-low-stock.mjs');
    for (const raw of [null, undefined, [], ['x'], 'tab', ['tab', 'liquid', 'injection', 'external', 'none']]) {
      const r = filterMedsByCategories(meds, raw);
      expect(r.meds).toHaveLength(5); expect(r.scope).toBe('');
    }
  });
  it('keeps only the chosen categories; "none" covers drugs without a category', async () => {
    const { filterMedsByCategories } = await import('./notify-low-stock.mjs');
    expect(filterMedsByCategories(meds, ['tab', 'injection']).meds.map((m) => m.id)).toEqual(['tab1', 'inj1']);
    expect(filterMedsByCategories(meds, ['none']).meds.map((m) => m.id)).toEqual(['none1']);
    expect(filterMedsByCategories(meds, ['tab', 'injection']).scope).toBe('ยาเม็ด · ยาฉีด');
  });
  it('the message says which categories it covers, and drugs of other categories are not counted', async () => {
    const { filterMedsByCategories, buildReport, buildText, buildFlex } = await import('./notify-low-stock.mjs');
    const { meds: picked, scope } = filterMedsByCategories(meds, ['injection']);
    const report = buildReport({ meds: picked, lots: [], scope, now: Date.parse('2026-11-30T03:00:00Z') });
    expect(report.zeroFloor.map((r) => r.name)).toEqual(['inj1']);
    expect(buildText(report, '30 พ.ย.')).toContain('เฉพาะหมวด: ยาฉีด');
    expect(JSON.stringify(buildFlex(report, '30 พ.ย.'))).toContain('เฉพาะหมวด: ยาฉีด');
    const all = buildReport({ meds, lots: [], now: Date.parse('2026-11-30T03:00:00Z') });
    expect(buildText(all, '30 พ.ย.')).not.toContain('เฉพาะหมวด');
  });
});

describe('per-category cards', () => {
  const NOW = Date.parse('2026-11-30T03:00:00Z');
  const m = (id, reqCategory, floor = 0) => ({ id, name: 'ยา ' + id, unit: 'หน่วย', active: true, floor, floorMin: 10, parFloor: 20, reqCategory });
  it('groups each flagged drug once under its category (none = no category set)', () => {
    const report = buildReport({ meds: [m('a', 'tab'), m('b', 'injection'), m('c', 'injection'), m('d', undefined)], lots: [], now: NOW });
    expect(Object.keys(report.byCategory).sort()).toEqual(['injection', 'none', 'tab']);
    expect(report.byCategory.injection).toHaveLength(2);
    const total = Object.values(report.byCategory).reduce((a, v) => a + v.length, 0);
    expect(total).toBe(4);
  });
  it('adds one card per category when 2+ categories are flagged, none when only one', () => {
    const two = buildFlex(buildReport({ meds: [m('a', 'tab'), m('b', 'injection')], lots: [], now: NOW }), 'x').contents.contents;
    const one = buildFlex(buildReport({ meds: [m('a', 'tab'), m('b', 'tab')], lots: [], now: NOW }), 'x').contents.contents;
    expect(two.length - one.length).toBe(2); // 2 category cards on top of the same alert-type cards
    expect(JSON.stringify(one)).not.toContain('แยกตามหมวด:');
  });
});

describe('substock-zero LINE message (home-screen buttons)', () => {
  const NOW = Date.parse('2026-12-02T03:00:00Z');
  const med = (id, o = {}) => ({ id, name: 'ยา ' + id, unit: 'เม็ด', active: true, parSub: 300, floor: 10, ...o });
  it('lists only active, substock-using drugs whose lots add up to 0 (HAD first, emptiest shelf first)', async () => {
    const { zeroSubstockMeds } = await import('./notify-substock-zero.mjs');
    const meds = [
      med('has', { }), med('zero-a', { floor: 20 }), med('zero-had', { had: true, floor: 50 }), med('zero-empty', { floor: 0 }),
      med('liquid', { noSubstock: true }), med('inactive', { active: false }), med('hold', { outOfStockSince: 1 }), med('nopar', { parSub: 0 }),
    ];
    const lots = [{ medId: 'has', qty: 5 }, { medId: 'zero-a', qty: 0 }];
    expect(zeroSubstockMeds(meds, lots).map((r) => r.id)).toEqual(['zero-had', 'zero-empty', 'zero-a']);
  });
  it('two wordings, same list; long lists become at most 5 cards (LINE size limits) with a "and N more" line', async () => {
    const { buildSubstockZeroFlex } = await import('./notify-substock-zero.mjs');
    const items = Array.from({ length: 50 }, (_, i) => ({ id: 'i' + i, name: 'ยาทดสอบตัวที่ ' + i, unit: 'เม็ด', bin: 'A' + i, floor: i, had: i === 0, parSub: 300 }));
    const e = buildSubstockZeroFlex(items, 'emergency', { now: NOW });
    const c = buildSubstockZeroFlex(items, 'cycle', { now: NOW });
    expect(JSON.stringify(e)).toContain('ต้องเบิกฉุกเฉิน');
    expect(JSON.stringify(c)).toContain('รีบนำยาเข้า substock');
    expect(e.contents.contents).toHaveLength(5);
    expect(JSON.stringify(e)).toContain('และอีก 15 รายการ');
    expect(JSON.stringify(e).length).toBeLessThan(50000);
    for (const b of e.contents.contents) expect(JSON.stringify(b).length).toBeLessThan(10000);
    // a drug whose shelf is also empty is flagged, and HAD drugs carry their tag
    expect(JSON.stringify(e)).toContain('หน้างานหมดด้วย');
    expect(JSON.stringify(e)).toContain('⚠ HAD');
    expect(e.altText.length).toBeLessThanOrEqual(400);
    const one = buildSubstockZeroFlex(items.slice(0, 3), 'cycle', { now: NOW, scope: 'ยาเม็ด' });
    expect(one.contents.type).toBe('bubble');
    expect(JSON.stringify(one)).toContain('เฉพาะหมวด: ยาเม็ด');
  });
});

describe('substock Min — 🚨 emergency marker inside "ต่ำกว่า par"', () => {
  const sub = (id, name, parSub, qty) => ({ med: { id, name, unit: 'เม็ด', active: true, parFloor: 100, floor: 100, parSub }, lot: { id: 'l' + id, medId: id, qty, exp: Date.now() + 400 * 86400000 } });
  it('marks below-Min rows urgent and lists them before rows that are only under par', () => {
    const a = sub('a', 'ยา A', 1000, 800); // under par, above Min (400) → normal round
    const b = sub('b', 'ยา B', 1000, 200); // below Min → ⚠ (a real "runs out before the delivery" case goes to the 🚨 emergency card instead)
    const rep = buildReport({ meds: [a.med, b.med], lots: [a.lot, b.lot], now: Date.now() });
    expect(rep.belowSubPar.map((r) => [r.id, !!r.urgent])).toEqual([['b', true], ['a', false]]);
    expect(buildText(rep)).toContain('⚠');
  });
  it('a below-Min drug already on the last printed requisition (≤ 9 days ago) is NOT urgent; overdue it is again', () => {
    const b = sub('b', 'ยา B', 1000, 200);
    const now = Date.now();
    const waiting = buildReport({ meds: [b.med], lots: [b.lot], now, requestedAt: { b: now - 3 * 86400000 } });
    expect(waiting.belowSubPar.map((r) => !!r.urgent)).toEqual([false]);
    const overdue = buildReport({ meds: [b.med], lots: [b.lot], now, requestedAt: { b: now - 10 * 86400000 } });
    expect(overdue.belowSubPar.map((r) => !!r.urgent)).toEqual([true]);
  });
});

describe('notify-low-stock — shelf surplus counts as substock supply (like selectors.shelfSurplus)', () => {
  const NOW = Date.parse('2026-11-25T03:00:00Z');
  const base = { active: true, unit: 'เม็ด', parFloor: 90, parSub: 130, used30: 90, usedPrev30: 0, noSubstock: false };
  // empty substock, but the shelf holds 560 against a Max of 90 → 470 surplus covers the 130 par
  const meds = [{ ...base, id: 's', name: 'SHELF HEAVY', floor: 560 }, { ...base, id: 't', name: 'TRULY EMPTY', floor: 40 }];
  const r = buildReport({ meds, lots: [], now: NOW, horizonDays: 7 });
  it('does not list a drug whose shelf surplus already covers its substock par, but still lists a really short one', () => {
    const names = [...r.emergency, ...r.zeroFloor, ...r.belowMin, ...r.belowSubPar].map((x) => x.name);
    expect(names).not.toContain('SHELF HEAVY');
    expect(names).toContain('TRULY EMPTY');
    expect(r.belowSubPar.map((x) => x.name)).not.toContain('SHELF HEAVY');
  });
});

describe('notify-low-stock — emergency horizon follows the requisition schedule', () => {
  it('days to the next regular delivery: between rounds → next round + lead; on a round day → today + lead', async () => {
    const { daysToNextRegularDelivery, requisitionDueIsos } = await import('./notify-low-stock.mjs');
    expect(requisitionDueIsos(2026, 12)).toEqual(['2026-12-01', '2026-12-14']);
    // Wed 9 Dec 2026 10:00 Bangkok → next round Mon 14 Dec, + 7 → 21 Dec = 12 days (11.9 rounded up)
    expect(daysToNextRegularDelivery(Date.parse('2026-12-09T03:00:00Z'), 7)).toBe(12);
    // the round day itself → it goes out today → 7 days
    expect(daysToNextRegularDelivery(Date.parse('2026-12-14T01:00:00Z'), 7)).toBe(7);
  });
  it('a drug already on the last requisition only has to last until that delivery', () => {
    const NOW = Date.parse('2026-12-09T03:00:00Z');
    const m = { id: 'w', name: 'WAITING', active: true, unit: 'เม็ด', parFloor: 10, parSub: 0, noSubstock: true, used30: 300, usedPrev30: 0, floor: 60 }; // 10/day → 6 days
    const far = buildReport({ meds: [m], lots: [], now: NOW, horizonDays: 12 });
    expect(far.emergency.map((e) => e.name)).toEqual(['WAITING']);           // 6 days < 12 × 1.3
    const ordered = buildReport({ meds: [m], lots: [], now: NOW, horizonDays: 12, requestedAt: { w: NOW - 4 * 86400000 } }); // arrives in 3 days
    expect(ordered.emergency.map((e) => e.name)).toEqual([]);                 // 6 days ≥ 3 × 1.3
  });
});
