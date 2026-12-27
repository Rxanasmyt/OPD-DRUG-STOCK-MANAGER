// Demo data for the manual screenshots — invented drugs/people only (nothing from the real hospital).
const DAY = 86400000;
const now = Date.now();
const m = (i, name, unit, form, o = {}) => ({
  id: 'm' + i, code: 'MED-' + String(i).padStart(4, '0'), name, unit, dosageForm: form, price: o.price ?? 2.5, had: !!o.had, fridge: !!o.fridge,
  active: true, parSub: o.parSub ?? 600, parFloor: o.parFloor ?? 300, floor: o.floor ?? 200, floorMin: o.floorMin ?? Math.round((o.parFloor ?? 300) * 0.4),
  bin: o.bin ?? 'A' + i, ...(o.binSub ? { binSub: o.binSub } : {}), used30: o.used30 ?? 900, usedPrev30: o.usedPrev30 ?? 850, volatility: 0.2, dispenseDays30: 22, lastCountTs: now - 12 * DAY,
  reqCategory: o.reqCategory ?? 'tab',
  ...(o.shortDays14 ? { shortDays14: o.shortDays14, shortQty14: o.shortQty14, shortLastTs: o.shortLastTs } : {}), // the "ควรนับก่อน" list
});
export const meds = [
  m(1, 'AMLODIPINE 10 mg เม็ด', 'เม็ด', 'เม็ด', { floor: 90, parFloor: 400, binSub: 'S1-1', bin: 'C4-6', used30: 3000, parSub: 1500, shortDays14: 5, shortQty14: 310, shortLastTs: now - DAY }),
  m(2, 'PARACETAMOL 500 mg เม็ด', 'เม็ด', 'เม็ด', { floor: 1800, parFloor: 2000, binSub: 'S1-3', bin: 'B1-2', used30: 9000, parSub: 6000 }),
  m(3, 'METFORMIN 500 mg เม็ด', 'เม็ด', 'เม็ด', { floor: 150, parFloor: 800, binSub: 'S1-4', bin: 'C2-1', used30: 5200, parSub: 3000, shortDays14: 3, shortQty14: 240, shortLastTs: now - DAY }),
  m(4, 'SIMVASTATIN 20 mg เม็ด', 'เม็ด', 'เม็ด', { floor: 700, parFloor: 800, binSub: 'S2-1', bin: 'C3-4', used30: 2600 }),
  m(5, 'OMEPRAZOLE 20 mg แคปซูล', 'แคปซูล', 'แคปซูล', { floor: 60, parFloor: 500, binSub: 'S2-2', bin: 'D1-3', used30: 3400, parSub: 2000, shortDays14: 2, shortQty14: 95, shortLastTs: now - 2 * DAY }),
  m(6, 'AMOXICILLIN 500 mg แคปซูล', 'แคปซูล', 'แคปซูล', { floor: 420, parFloor: 600, binSub: 'S2-4', bin: 'D2-2', used30: 2800, shortDays14: 2, shortQty14: 60, shortLastTs: now - 2 * DAY }),
  m(7, 'CEFTRIAXONE 1 g ขวด', 'ขวด', 'ฉีด', { floor: 25, parFloor: 120, binSub: 'S3-1', bin: 'IPD-1', used30: 600, parSub: 300, reqCategory: 'injection' }),
  m(8, 'ADRENALINE 1 mg/ml amp', 'amp', 'ฉีด', { floor: 18, parFloor: 40, binSub: 'S3-2', bin: 'ER-1', had: true, used30: 90, reqCategory: 'injection' }),
  m(9, 'INSULIN REGULAR 100 u/ml vial', 'vial', 'ฉีด', { floor: 14, parFloor: 30, binSub: 'FR-2', bin: 'FR-1', fridge: true, price: 180, used30: 70, reqCategory: 'injection' }),
  m(10, 'SALBUTAMOL 2.5 mg/2.5 ml neb', 'amp', 'พ่น', { floor: 110, parFloor: 200, binSub: 'S4-1', bin: 'E1-1', used30: 700 }),
  m(11, 'LORATADINE 10 mg เม็ด', 'เม็ด', 'เม็ด', { floor: 380, parFloor: 400, binSub: 'S2-5', bin: 'B2-5', used30: 1200 }),
  m(12, 'CALAMINE LOTION 120 ml', 'ขวด', 'ภายนอก', { floor: 40, parFloor: 60, binSub: 'S4-3', bin: 'X-2', used30: 130, reqCategory: 'external' }),
];
const lot = (i, medId, no, days, qty) => ({ id: 'l' + i, code: 'LOT-' + String(i).padStart(4, '0'), medId, lotNo: no, exp: now + days * DAY, qty, receivedTs: now - 40 * DAY });
export const lots = [
  lot(1, 'm1', 'A2609', 400, 900), lot(2, 'm1', 'A2511', 120, 400), lot(3, 'm2', 'ปรับยอด (นับสต็อก)', 36500, 2000), lot(9, 'm2', 'P2607', 200, 1500), lot(4, 'm3', 'M2610', 300, 1800),
  lot(5, 'm5', 'O2608', 260, 1200), { id: 'l6', code: 'LOT-0006', medId: 'm7', lotNo: 'C2605', qty: 140 }, lot(7, 'm8', 'E2606', 210, 30), lot(8, 'm9', 'I2604', 90, 20),
];
export const floorLots = [
  { id: 'f1', medId: 'm1', lotNo: 'A2511', exp: now + 120 * DAY, qty: 90 },
  { id: 'f2', medId: 'm3', lotNo: 'M2610', exp: now + 300 * DAY, qty: 150 },
  { id: 'f3', medId: 'm5', lotNo: 'O2608', exp: now + 260 * DAY, qty: 60 },
];
/** The last printed requisitions (whRequestRounds/{category}): asked, and what has been received since. */
const rl = (qty, receivedQty) => ({ qty, curBalanceAtPrint: 0, ...(receivedQty ? { receivedQty } : {}) });
export const requestRounds = {
  tab: { sheetId: 'tab-demo', printedAt: now - 10 * DAY, printedBy: 'ภก.ตัวอย่าง ใจดี', firstReceivedAt: now - 5 * DAY, lines: { m1: rl(900, 900), m2: rl(4000, 2000), m3: rl(1500), m4: rl(600), m5: rl(1000, 1000), m6: rl(600), m10: rl(600), m11: rl(600) } },
  injection: { sheetId: 'injection-demo', printedAt: now - 5 * DAY, printedBy: 'ภก.ตัวอย่าง ใจดี', lines: { m7: rl(200), m8: rl(100), m9: rl(30, 30) } },
  external: { sheetId: 'external-demo', printedAt: now - 5 * DAY, printedBy: 'ภก.ตัวอย่าง ใจดี', lines: { m12: rl(60) } },
};
export const users = [
  { id: 'demo', role: 'admin', name: 'ภก.ตัวอย่าง ใจดี', username: 'demo.admin', dept: 'เภสัชกรรม', active: true, createdAt: now - 90 * DAY },
  { id: 'u2', role: 'tech', name: 'จพ.ตัวอย่าง รักงาน', username: 'demo.tech', dept: 'เภสัชกรรม', active: true, createdAt: now - 60 * DAY },
  { id: 'u3', role: 'pharm', name: 'ภญ.ตัวอย่าง ขยันดี', username: 'demo.pharm', dept: 'เภสัชกรรม', active: false, createdAt: now - 2 * 3600000 },
];
export const txs = [
  { id: 't1', type: 'transfer', name: 'PARACETAMOL 500 mg เม็ด', medId: 'm2', qty: 200, unit: 'เม็ด', by: 'ภก.ตัวอย่าง ใจดี', ts: now - 3 * 3600000 },
  { id: 't2', type: 'adjust', name: 'METFORMIN 500 mg เม็ด', medId: 'm3', qty: 180, unit: 'เม็ด', by: 'ภก.ตัวอย่าง ใจดี', ts: now - 26 * 3600000 },
  { id: 't3', type: 'damaged', name: 'AMOXICILLIN 500 mg แคปซูล', medId: 'm6', qty: -20, unit: 'แคปซูล', by: 'จพ.ตัวอย่าง รักงาน', reason: 'แตก/หก', ts: now - 50 * 3600000 },
  { id: 't4', type: 'damaged', name: 'CALAMINE LOTION 120 ml', medId: 'm12', qty: -1, unit: 'ขวด', by: 'ภก.ตัวอย่าง ใจดี', reason: 'ฉลากหลุด/อ่านไม่ออก', ts: now - 98 * 3600000 },
  { id: 't5', type: 'expired', name: 'ADRENALINE 1 mg/ml amp', medId: 'm8', qty: -6, unit: 'amp', by: 'ภก.ตัวอย่าง ใจดี', reason: 'หมดอายุ', ts: now - 170 * 3600000 },
];

const bkkToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
const ret = (id, hn, medId, medName, medCode, unit, qty, price, reason, minsAgo) => ({ id, medId, medName, medCode, unit, category: 'x', hn, qty, unitPrice: price, value: qty * price, reason, note: '—', date: bkkToday, ts: now - minsAgo * 60000, by: 'ภก.ตัวอย่าง ใจดี' });
export const returnsToday = [
  ret('r1', '6612345', 'm2', 'PARACETAMOL 500 mg เม็ด', 'MED-0002', 'เม็ด', 30, 1.2, 'ยาตามอาการเหลือ', 25),
  ret('r2', '6612345', 'm3', 'METFORMIN 500 mg เม็ด', 'MED-0003', 'เม็ด', 60, 0.8, 'ยาโรคเรื้อรังเหลือเยอะ', 24),
  ret('r3', '6698765', 'm6', 'AMOXICILLIN 500 mg แคปซูล', 'MED-0006', 'แคปซูล', 14, 2.5, 'แพ้ยา/ผลข้างเคียงการรักษา', 8),
];

// ~20 months of invented return history (for the 📊 แดชบอร์ดคืนยา screenshots): 6–12 returns a month, spread over drugs/categories/reasons.
const HIST = [
  ['m2', 'PARACETAMOL 500 mg เม็ด', 'MED-0002', 'เม็ด', 'pain', 1.2], ['m3', 'METFORMIN 500 mg เม็ด', 'MED-0003', 'เม็ด', 'endocrine', 0.8],
  ['m6', 'AMOXICILLIN 500 mg แคปซูล', 'MED-0006', 'แคปซูล', 'antimicrobial', 2.5], ['m4', 'AMLODIPINE 10 mg เม็ด', 'MED-0004', 'เม็ด', 'cardio', 1.6],
  ['m5', 'OMEPRAZOLE 20 mg แคปซูล', 'MED-0005', 'แคปซูล', 'gi', 3.1],
];
const HIST_REASONS = ['ปรับเปลี่ยนการรักษา', 'Non-compliance', 'ไม่ประสงค์รับยา', 'ได้ยาเกินจากวันนัดรอบก่อน', 'แพ้ยา/ผลข้างเคียงการรักษา', 'ยาโรคเรื้อรังเหลือเยอะ'];
export function returnsHistory(nowMs = Date.now()) {
  const out = []; let k = 0;
  const base = new Date(nowMs + 7 * 3600000);
  for (let mi = 0; mi < 20; mi++) {
    const d0 = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - mi, 1));
    const n = 6 + ((mi * 5) % 7);
    for (let j = 0; j < n; j++) {
      const h = HIST[(k + j) % HIST.length]; const day = 1 + ((j * 4 + mi) % 27);
      const date = `${d0.getUTCFullYear()}-${String(d0.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const qty = 10 + ((k * 7 + j * 13) % 60);
      out.push({ id: 'h' + (k++), medId: h[0], medName: h[1], medCode: h[2], unit: h[3], category: h[4], hn: '66' + String(100000 + k), qty, unitPrice: h[5], value: Math.round(qty * h[5] * 10) / 10, reason: HIST_REASONS[(k + mi) % HIST_REASONS.length], note: '—', date, ts: Date.parse(date + 'T03:00:00Z'), by: 'ภก.ตัวอย่าง ใจดี' });
    }
  }
  return out;
}

// Per-month dispensing summaries (meta/dispensed-YYYY-MM) for the return-rate card on the returns dashboard — complete for every month before now.
export function dispensedHistory(nowMs = Date.now()) {
  const out = {};
  const base = new Date(nowMs + 7 * 3600000);
  const qtyBy = { m2: 900, m3: 1100, m6: 700, m4: 1300, m5: 160 }; // m5 (OMEPRAZOLE) is dispensed little but returned a lot → flagged
  for (let mi = 1; mi <= 20; mi++) {
    const d0 = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - mi, 1));
    const month = `${d0.getUTCFullYear()}-${String(d0.getUTCMonth() + 1).padStart(2, '0')}`;
    const meds = {};
    for (const h of HIST) { const qty = Math.round(qtyBy[h[0]] * (0.9 + ((mi * 7) % 5) / 25)); meds[h[0]] = { name: h[1], unit: h[3], category: h[4], qty, value: Math.round(qty * h[5]) }; }
    out['meta/dispensed-' + month] = { month, computedAt: nowMs, daysInMonth: 30, expectedDays: 30, coveredDays: 30, coverage: 1, meds };
  }
  return out;
}
