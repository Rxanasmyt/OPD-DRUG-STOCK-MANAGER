import { describe, it, expect } from 'vitest';
import { analyzeTrend, columnChart, stackStrip, buildMonthlyReport, buildMonthlyFlex, groupReturns as scriptGroup, monthLabel, shiftMonth, previousMonthOf, monthRange, CATEGORY_LABELS, REVERSAL_PREFIX, buildMonthlyDetailFlex } from './notify-monthly-returns.mjs';
import { groupReturns as appGroup } from '../src/utils/returnsSummary';
import { RETURN_REASON_GROUPS, REVERSAL_PREFIX as APP_REVERSAL } from '../src/utils/returnReasons';
import { DRUG_CATEGORIES } from '../src/data/categories';

const rec = (o) => ({ id: o.id ?? 'r' + Math.random().toString(36).slice(2, 8), medId: 'm1', medName: 'PARACETAMOL 500 mg', medCode: 'M1', unit: 'เม็ด', category: 'pain', hn: '1', qty: 10, unitPrice: 2, value: 20, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-15', ts: Date.parse('2026-10-15T03:00:00Z'), by: 'x', ...o });
const data = [
  rec({ id: 'a', value: 200, qty: 100, hn: '1' }),
  rec({ id: 'b', category: 'cardio', medId: 'm2', medName: 'AMLODIPINE', value: 600, qty: 300, hn: '2', reason: 'Non-compliance' }),
  rec({ id: 'c', category: 'cardio', medId: 'm2', medName: 'AMLODIPINE', value: 100, qty: 50, hn: '3', reason: 'ไม่ประสงค์รับยา' }),
  // cancelled: original c is cancelled by a reversal row
  rec({ id: 'rev', category: 'cardio', medId: 'm2', medName: 'AMLODIPINE', value: 100, qty: 50, hn: '3', reason: REVERSAL_PREFIX + 'ไม่ประสงค์รับยา', note: '#c' }),
  rec({ id: 'd', value: 50, qty: 20, hn: '4', reason: 'เหตุผลที่พิมพ์เอง' }),
  rec({ id: 'old', value: 10, qty: 5, hn: '5', reason: '' }),
  // previous months
  rec({ id: 'p1', date: '2026-09-10', value: 400, qty: 80 }),
  rec({ id: 'p2', date: '2026-08-10', value: 100, qty: 20 }),
];

describe('monthly returns report — numbers', () => {
  const rep = buildMonthlyReport({ records: data, month: '2026-10' });
  it('nets a cancelled return to zero and counts only live originals', () => {
    expect(rep.total.value).toBe(200 + 600 + 50 + 10); // c cancelled by rev
    expect(rep.total.count).toBe(4); // a, b, d, old (c cancelled, rev not counted)
    expect(rep.total.hn).toBe(4);
  });
  it('compares with the previous month and has a 6-month trend ending at the report month', () => {
    expect(rep.prev).toEqual({ count: 1, value: 400 });
    expect(rep.trend).toHaveLength(6);
    expect(rep.trend[5].month).toBe('2026-10');
    expect(rep.trend[0].month).toBe('2026-05');
  });
  it('groups by category and by reason (reversal counts against the ORIGINAL reason; free text and missing reasons have their own buckets)', () => {
    expect(rep.byCategory.map((g) => [g.key, g.value, g.count])).toEqual([['cardio', 600, 1], ['pain', 260, 3]]);
    const r = Object.fromEntries(rep.byReason.map((g) => [g.key, [g.value, g.count]]));
    expect(r.patient).toEqual([600, 1]); // Non-compliance 600 + ไม่ประสงค์รับยา (100 - 100)
    expect(r.treat).toEqual([200, 1]);
    expect(r.other).toEqual([50, 1]);
    expect(r.unknown).toEqual([10, 1]);
  });
  it('lists top returned drugs by value', () => {
    expect(rep.topMeds[0]).toMatchObject({ name: 'AMLODIPINE', value: 600 });
  });
  it('an empty month yields a single short card', () => {
    const e = buildMonthlyReport({ records: [], month: '2026-10' });
    expect(e.empty).toBe(true);
    expect(buildMonthlyFlex(e).contents.contents).toHaveLength(1);
  });
});

describe('monthly returns report — dates', () => {
  it('Thai month label uses the Buddhist year', () => { expect(monthLabel('2026-10')).toBe('ตุลาคม 2569'); });
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-10', -5)).toBe('2026-05');
  });
  it('"previous month" is decided by the Bangkok calendar (1 Dec 00:30 Bangkok = 30 Nov UTC)', () => {
    expect(previousMonthOf(Date.parse('2026-11-30T17:30:00Z'))).toBe('2026-11'); // already 1 Dec in Bangkok
    expect(previousMonthOf(Date.parse('2026-12-01T02:00:00Z'))).toBe('2026-11');
  });
  it('month range handles February in a leap year', () => { expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' }); });
});

describe('monthly returns report — Flex', () => {
  const rep = buildMonthlyReport({ records: data, month: '2026-10' });
  const flex = buildMonthlyFlex(rep);
  it('eight swipeable cards: overview, trend, daily, by category, by reason, reason detail, top drugs, insights', () => {
    expect(flex.contents.type).toBe('carousel');
    expect(flex.contents.contents).toHaveLength(8);
    const s = JSON.stringify(flex);
    for (const t of ['รายงานคืนยารายเดือน', 'แนวโน้ม 6 เดือน', 'ลักษณะการคืนรายวัน', 'แยกตามหมวดหมู่ยา', 'แยกตามเหตุผลการคืนยา', 'เหตุผลการคืนแบบละเอียด', 'ยาคืนมูลค่าสูงสุด', 'ข้อสังเกตจากรายงาน']) expect(s).toContain(t);
  });
  it('buttons deep-link into the app at that month and view', () => {
    const uris = flex.contents.contents.map((b) => b.footer.contents[0].action.uri);
    expect(uris[0]).toMatch(/\?r=returns&m=2026-10&v=all$/);
    expect(uris[3]).toMatch(/&v=cat$/);
    expect(uris[4]).toMatch(/&v=reason$/);
    expect(uris[5]).toMatch(/&v=reason$/);
  });
  it('stays well inside LINE limits even with many groups', () => {
    const many = Array.from({ length: 200 }, (_, i) => rec({ id: 'x' + i, medId: 'z' + i, medName: 'ยาตัวที่ ' + i, category: Object.keys(CATEGORY_LABELS)[i % 21], reason: 'เหตุผล ' + i, value: 10 + i, hn: String(i) }));
    const big = buildMonthlyFlex(buildMonthlyReport({ records: many, month: '2026-10' }));
    expect(JSON.stringify(big).length).toBeLessThan(50000); // LINE: carousel ≤ 50 KB
    for (const b of big.contents.contents) expect(JSON.stringify(b).length).toBeLessThan(10000); // LINE: bubble ≤ 10 KB
    expect(big.altText.length).toBeLessThanOrEqual(400);
  });
});

describe('script ↔ app parity (the script keeps a copy of the app logic)', () => {
  it('reversal prefix, reason groups and category labels match the app', () => {
    expect(REVERSAL_PREFIX).toBe(APP_REVERSAL);
    expect(Object.keys(CATEGORY_LABELS).sort()).toEqual(DRUG_CATEGORIES.map((c) => c.id).sort());
    for (const c of DRUG_CATEGORIES) expect(CATEGORY_LABELS[c.id]).toBe(c.label);
    const copy = RETURN_REASON_GROUPS.map((g) => g.reasons.join('|')).join('/');
    expect(copy).toBe(scriptGroupReasons());
  });
  it('grouping totals are identical in the script and the app for the same records', () => {
    for (const by of ['cat', 'reason']) {
      const a = scriptGroup(data.filter((r) => r.date.startsWith('2026-10')), by).map((g) => [g.key, g.label, g.count, g.qty, g.value]);
      const b = appGroup(data.filter((r) => r.date.startsWith('2026-10')), by).map((g) => [g.key, g.label, g.count, g.qty, g.value]);
      expect(a).toEqual(b);
    }
  });
});

// reasons per group as the script sees them, derived through its own grouping of one record per app reason
function scriptGroupReasons() {
  return RETURN_REASON_GROUPS.map((g) => g.reasons.filter((r) => scriptGroup([rec({ reason: r })], 'reason')[0].key === g.key).join('|')).join('/');
}

describe('monthly returns report — charts', () => {
  const series = (vals) => vals.map((value, i) => ({ month: '2026-0' + (i + 1), value, count: 1 }));
  it('trend direction: rising, falling and flat (within ±5%/month)', () => {
    expect(analyzeTrend(series([100, 200, 300, 400, 500, 600])).dir).toBe('up');
    expect(analyzeTrend(series([600, 500, 400, 300, 200, 100])).dir).toBe('down');
    expect(analyzeTrend(series([300, 310, 295, 305, 300, 302])).dir).toBe('flat');
    expect(analyzeTrend(series([0, 0, 0, 0, 0, 0])).dir).toBe('flat');
  });
  it('trend reports the average and the peak month', () => {
    const t = analyzeTrend(series([100, 900, 200, 200, 100, 100]));
    expect(t.avg).toBe(267);
    expect(t.peakMonth).toBe('2026-02');
  });
  it('column heights are proportional to value (tallest = 96px) and never vanish', () => {
    const cols = columnChart([{ label: 'a', value: 1000, color: '#000' }, { label: 'b', value: 500, color: '#000' }, { label: 'c', value: 0, color: '#000' }])[0].contents;
    const h = cols.map((c) => parseInt(c.contents[1].height, 10));
    expect(h).toEqual([96, 48, 3]);
  });
  it('a column must not use alignItems:center — a filler-only bar would collapse to zero width', () => {
    const col = columnChart([{ label: 'a', value: 5, color: '#000' }])[0].contents[0];
    expect(col.alignItems).toBeUndefined();
  });
  it('compact value labels (14,820 → 14.8k)', () => {
    const cols = columnChart([{ label: 'a', value: 14820, color: '#000' }, { label: 'b', value: 950, color: '#000' }])[0].contents;
    expect(cols.map((c) => c.contents[0].text)).toEqual(['14.8k', '950']);
  });
  it('stack strip uses whole-percent integer flex and skips empty parts; null when there is nothing', () => {
    const s = stackStrip([{ value: 600, color: '#a' }, { value: 300, color: '#b' }, { value: 0, color: '#c' }, { value: 100, color: '#d' }]);
    expect(s.contents.map((x) => x.flex)).toEqual([60, 30, 10]);
    expect(stackStrip([{ value: 0, color: '#a' }])).toBeNull();
  });
  it('the report carries trend info and the cards show it', () => {
    const rep = buildMonthlyReport({ records: data, month: '2026-10' });
    expect(['up', 'down', 'flat']).toContain(rep.trendInfo.dir);
    const s = JSON.stringify(buildMonthlyFlex(rep));
    expect(s).toContain('แนวโน้ม');
    expect(s).toContain('จำนวนครั้งที่คืนในแต่ละเดือน');
  });
});

describe('monthly returns report — detail', () => {
  const R = (o) => ({ id: 'q' + Math.random(), medId: 'm1', medName: 'PARACETAMOL', unit: 'เม็ด', category: 'pain', hn: '1', qty: 10, value: 100, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-05', ...o });
  const recs = [
    R({ date: '2026-10-05', value: 500 }),                                   // Monday
    R({ date: '2026-10-05', value: 200, hn: '2', category: 'cardio', medId: 'm2', medName: 'AMLODIPINE' }),
    R({ date: '2026-10-14', value: 900, hn: '3', category: 'cardio', medId: 'm2', medName: 'AMLODIPINE', reason: 'แพ้ยา/ผลข้างเคียงการรักษา' }),
    R({ date: '2026-10-14', value: 50, hn: '4', reason: 'จ่ายยาผิดตัว/ผิดความแรง' }),
    R({ date: '2026-09-10', value: 400, category: 'cardio', medId: 'm2', medName: 'AMLODIPINE' }),
    R({ date: '2025-10-08', value: 1000, hn: '9' }),                         // same month last year
    R({ id: 'cx', date: '2026-10-20', value: 70, hn: '5' }),
    R({ date: '2026-10-21', value: 70, hn: '5', reason: REVERSAL_PREFIX + 'ปรับเปลี่ยนการรักษา', note: '#cx' }),
  ];
  const rep = buildMonthlyReport({ records: recs, month: '2026-10' });

  it('daily series covers every day of the month (31) with value and count; peak day found', () => {
    expect(rep.daily).toHaveLength(31);
    expect(rep.daily[4]).toMatchObject({ day: 5, count: 2, value: 700 });
    expect(rep.peakDay).toMatchObject({ day: 14, value: 950, count: 2 });
  });
  it('weekday counts use the Bangkok calendar date (5 Oct 2026 is a Monday)', () => {
    expect(rep.weekday[0]).toMatchObject({ label: 'จ.', count: 2 });
    expect(rep.weekday[2]).toMatchObject({ label: 'พ.', count: 2 }); // 14 Oct 2026 is a Wednesday
    expect(rep.weekday[1].count).toBe(0); // Tuesday 20 Oct return was cancelled
  });
  it('year-on-year compares with the same month last year', () => {
    expect(rep.yoy).toEqual({ month: '2025-10', count: 1, value: 1000 });
  });
  it('categories carry the previous month value and their biggest drug', () => {
    const cardio = rep.byCategory.find((g) => g.key === 'cardio');
    expect(cardio.prevValue).toBe(400);
    expect(cardio.topMed).toBe('AMLODIPINE');
  });
  it('safety flags: ADR and dispensing-error counts, with drug names for ADR; cancelled returns counted', () => {
    expect(rep.safety.adr.count).toBe(1);
    expect(rep.safety.adr.drugs[0]).toEqual({ name: 'AMLODIPINE', count: 1 });
    expect(rep.safety.error.count).toBe(1);
    expect(rep.safety.cancelled).toBe(1);
  });
  it('insights state the facts in words and flag the safety items first-class', () => {
    const text = rep.insights.join('\n');
    expect(text).toContain('วันที่คืนมูลค่าสูงสุด: วันที่ 14');
    expect(text).toContain('เทียบเดือนเดียวกันปีก่อน');
    expect(text).toContain('⚠ คืนเพราะแพ้ยา/ผลข้างเคียง 1 ครั้ง');
    expect(text).toContain('ยกเลิกรายการคืน 1 รายการ');
  });
  it('the summary card shows average per return and the safety banner', () => {
    const s = JSON.stringify(buildMonthlyFlex(rep).contents.contents[0]);
    expect(s).toContain('เฉลี่ย/ครั้ง');
    expect(s).toContain('ข้อควรเฝ้าระวัง');
  });
  it('an empty month still produces one short card and no insights', () => {
    const e = buildMonthlyReport({ records: [], month: '2026-10' });
    expect(e.insights).toEqual([]);
    expect(buildMonthlyFlex(e).contents.contents).toHaveLength(1);
  });
});


describe('full details as designed cards (no long text, no need to open the app)', () => {
  const r = (o) => ({ id: 'x' + Math.random(), medId: 'm1', medName: 'PARACETAMOL 500 mg', unit: 'เม็ด', category: 'pain', hn: '123456', qty: 10, value: 20, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-05', ...o });
  const flat = (res) => JSON.stringify(res.messages);
  it('sends Flex carousels (never plain text) listing every category, reason and drug — never a patient identifier', async () => {
    const { buildMonthlyReport, buildMonthlyDetailFlex } = await import('./notify-monthly-returns.mjs');
    const rep = buildMonthlyReport({ records: [r({}), r({ medId: 'm2', medName: 'AMLODIPINE 10 mg', category: 'cardio', value: 90, qty: 30, hn: '999888', reason: 'Non-compliance' }), r({ medId: 'm1', reason: 'ไม่ประสงค์รับยา' })], month: '2026-10' });
    const res = buildMonthlyDetailFlex(rep);
    expect(res.omitted).toBe(0);
    for (const m of res.messages) { expect(m.type).toBe('flex'); expect(m.contents.type).toBe('carousel'); }
    const text = flat(res);
    for (const needle of ['PARACETAMOL 500 mg', 'AMLODIPINE 10 mg', 'ทุกหมวดหมู่ยา', 'ทุกเหตุผลการคืนยา', 'Non-compliance', 'รายการยา ลำดับ 1–2']) expect(text).toContain(needle);
    expect(text).not.toContain('123456'); // HN never leaves the app
    expect(text).not.toContain('999888');
    // AMLODIPINE (90 baht) is rank 1, PARACETAMOL (40 baht) rank 2
    expect(text.indexOf('AMLODIPINE 10 mg')).toBeLessThan(text.indexOf('PARACETAMOL 500 mg', text.indexOf('รายการยา ลำดับ')));
  });
  it('a cancelled return is netted out of the drug totals', async () => {
    const { buildMonthlyReport, buildMonthlyDetailFlex, REVERSAL_PREFIX } = await import('./notify-monthly-returns.mjs');
    const orig = r({ id: 'orig', value: 100, qty: 50 });
    const rev = r({ id: 'rev', reason: REVERSAL_PREFIX + 'ปรับเปลี่ยนการรักษา', note: '#orig', value: 100, qty: 50 });
    const rep = buildMonthlyReport({ records: [orig, rev, r({ medId: 'm3', medName: 'KEPT DRUG', value: 10, qty: 1 })], month: '2026-10' });
    const text = flat(buildMonthlyDetailFlex(rep));
    expect(text).toContain('KEPT DRUG');
    expect(text).not.toContain('PARACETAMOL 500 mg'); // its only return was cancelled
  });
  it('a long month obeys LINE limits (≤12 bubbles, bubble <10 KB, carousel <50 KB), is capped, and says how many drugs are left', async () => {
    const { buildMonthlyReport, buildMonthlyDetailFlex, MAX_DETAIL_CAROUSELS } = await import('./notify-monthly-returns.mjs');
    const cats = ['pain', 'cardio', 'antibiotic', 'gi', 'diabetes', 'respiratory'];
    const many = Array.from({ length: 600 }, (_, i) => r({ medId: 'd' + i, medName: 'ยาทดสอบชื่อยาวพอสมควรตัวที่ ' + i + ' 500 mg/5 ml', category: cats[i % 6], value: 1000 - i, qty: 5 + i, reason: ['ปรับเปลี่ยนการรักษา', 'Non-compliance', 'ไม่ประสงค์รับยา', 'แพ้ยา/ผลข้างเคียง'][i % 4] }));
    const rep = buildMonthlyReport({ records: many, month: '2026-10' });
    const res = buildMonthlyDetailFlex(rep);
    expect(res.messages.length).toBeLessThanOrEqual(MAX_DETAIL_CAROUSELS);
    for (const m of res.messages) {
      expect(m.contents.contents.length).toBeLessThanOrEqual(12);
      expect(JSON.stringify(m).length).toBeLessThan(50000);
      expect(m.altText.length).toBeLessThanOrEqual(400);
      for (const b of m.contents.contents) expect(JSON.stringify(b).length).toBeLessThan(10000);
    }
    expect(res.omitted).toBeGreaterThan(0);
    expect(flat(res)).toContain('รายการยา');
    expect(flat(res)).toContain('และอีก ' + res.omitted.toLocaleString('en-US') + ' รายการยา');
  });
  it('an empty month has no detail messages', async () => {
    const { buildMonthlyReport, buildMonthlyDetailFlex } = await import('./notify-monthly-returns.mjs');
    expect(buildMonthlyDetailFlex(buildMonthlyReport({ records: [], month: '2026-10' })).messages).toEqual([]);
  });
});

describe('unknown / retired category ids share ONE "ยังไม่ระบุหมวด" group (not several rows with the same label)', () => {
  const r = (o) => ({ id: 'x' + Math.random(), medId: 'm1', medName: 'ยา', unit: 'เม็ด', category: 'pain', hn: '1', qty: 1, value: 100, reason: 'ปรับเปลี่ยนการรักษา', note: '', date: '2026-10-05', ...o });
  it('groupReturns merges them and keeps the total', async () => {
    const { groupReturns } = await import('./notify-monthly-returns.mjs');
    const g = groupReturns([r({ category: 'pain' }), r({ category: 'old-cat-1', value: 50 }), r({ category: 'old-cat-2', value: 30 }), r({ category: undefined, value: 20 }), r({ category: 'other', value: 10 })], 'cat');
    expect(g.map((x) => x.label)).toEqual(expect.arrayContaining(['ยาแก้ปวด/ลดไข้/ต้านอักเสบ (NSAID)']));
    const others = g.filter((x) => x.label.includes('ยังไม่ระบุ'));
    expect(others).toHaveLength(1);
    expect(others[0].value).toBe(110); // 50 + 30 + 20 + 10
    expect(others[0].count).toBe(4);
  });
  it('the app copy (src/utils/returnsSummary.ts) behaves the same', async () => {
    const { groupReturns } = await import('../src/utils/returnsSummary.ts');
    const g = groupReturns([r({ category: 'pain' }), r({ category: 'old-cat-1', value: 50 }), r({ category: 'old-cat-2', value: 30 })], 'cat');
    expect(g.filter((x) => x.label.includes('ยังไม่ระบุ'))).toHaveLength(1);
    expect(g.find((x) => x.label.includes('ยังไม่ระบุ'))?.value).toBe(80);
  });
});

// LINE rejects a whole message when any text node is empty/undefined — a legacy return row without a drug name/unit must not
// make the monthly report fail to send.
describe('monthly returns report — rows with missing fields still render valid LINE text', () => {
  const textsOf = (o, out = []) => { if (Array.isArray(o)) o.forEach((x) => textsOf(x, out)); else if (o && typeof o === 'object') { if (o.type === 'text') out.push(o.text); for (const k in o) textsOf(o[k], out); } return out; };
  it('has no empty/undefined text node', () => {
    const rows = [rec({ id: 'x1', medName: undefined, medId: 'm9', unit: undefined, value: 90, qty: 3 }), rec({ id: 'x2', medName: undefined, medId: undefined, value: 10, qty: 1 }), ...data];
    const rep = buildMonthlyReport({ records: rows, month: '2026-10' });
    const texts = [...textsOf(buildMonthlyFlex(rep)), ...buildMonthlyDetailFlex(rep).messages.flatMap((m) => textsOf(m))];
    expect(texts.length).toBeGreaterThan(10);
    for (const t of texts) { expect(typeof t).toBe('string'); expect(t.trim()).not.toBe(''); expect(t).not.toMatch(/undefined|NaN/); }
  });
});
