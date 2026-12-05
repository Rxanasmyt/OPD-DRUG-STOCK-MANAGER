#!/usr/bin/env node
// One-time data fix for a real request (2026-12): "ตรวจสอบว่ายาตัวใดที่ยังไม่มีในแอพ" against the four FY70 requisition sheets
// (ยาเม็ด / ยาน้ำ / ยาใช้ภายนอก / ยาฉีด) followed by "เพิ่มทั้ง 4 ตัวตามใบเบิกเลย". Compared with the rows reconciled in 2026-10
// (scripts/data/warehouse-codes.csv, 292 rows) the sheets gained 8 rows; 4 of them are not in the app:
//   • Levetiracetam 500 mg (ยาเม็ด)            — the seed list only has it as "ไม่มียานี้ใน รพ." (never became a live med)
//   • Cefalexin syrup 125 mg/5 ml (ยาน้ำ)       — the app only has the 250 mg/5 ml bottle (a different strength)
//   • Bemiparin 7,500 IU (ยาฉีด)                — the app only has the 5,000 IU syringe (added by the 2026-10 script)
//   • Human Rabies Immunoglobulin (HRIG) 400 U/2 ml (ยาฉีด) — the app has HRIG 150 iu/ml (strength as written on the sheet is used here; the sheet
//     row carries the same 400 U/2 ml as the ERIG row, so confirm it with the warehouse)
//   • Povidine 30 ml 10% (ยาใช้ภายนอก, code 1300398) — the app only has Betadine 15 ml and a 450 ml bottle
//   • ยาหอมนวโกฐ ตราโพธิ์ทอง 200 mg. (ยาเม็ด, code 1600310) — the app only has the ธงทอง / ธนัทเฮิร์บ brands
// The first 4 rows (Levetiracetam, Cefalexin, Bemiparin, HRIG) carry no warehouse code on the sheet, so none is written; the last 2 have one.
//
// Same approach as add-missing-meds-2026-10.mjs: the new meds get their known fields (name/unit/dosageForm/route/reqCategory/had) and PLACEHOLDER
// operational fields (price 0, bin '', par 0) — a pharmacist fills price/shelf/par in via MedsScreen. par 0 is safe: it never raises a false
// replenishment suggestion. Code (MED-NNNN) is minted exactly like addMed() does (atomic transaction on meta/medSeq).
// floorMin is deliberately NOT written (the 2026-10 script stored 0 = "never flag low", which would silently mute the med once a Max is set) —
// Min stays automatic (50% of Max) until someone types one.
//
// Also repairs that 2026-10 leftover: the 5 meds added back then (Amikacin, Bemiparin 5,000, Meropenem, Tazocin, KY Jelly) still carry floorMin 0;
// where it is still exactly 0 it is removed so the automatic Min applies (a hand-set Min other than 0 is never touched).
//
// SAFETY: dry run by default — pass --confirm to actually write. Re-running is safe: a med whose name already exists is skipped.
//
// Usage:
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/add-missing-meds-2026-12.mjs
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/add-missing-meds-2026-12.mjs --confirm

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

export const NEW_MEDS = [
  { name: 'Levetiracetam 500 mg.', unit: 'เม็ด', dosageForm: 'Tablet', route: 'oral', reqCategory: 'tab', had: false },
  { name: 'Cefalexin syrup 125 mg/5 ml', unit: 'ขวด', dosageForm: 'Syrup', route: 'oral', reqCategory: 'liquid', had: false },
  { name: 'Bemiparin 7,500 IU', unit: 'Syringe', dosageForm: 'Injection', route: 'injection', reqCategory: 'injection', had: true },
  { name: 'Human Rabies Immunoglobulin (HRIG) 400 U/2 ml', unit: 'Vial', dosageForm: 'Injection', route: 'injection', reqCategory: 'injection', had: false },
  // These two sheet rows DO carry a warehouse code. Povidine: the sheet's name says 30 ml but its unit column says "Amphule (10 ml.)" (looks copied from
  // another row) — the 30 ml bottle named on the row is used.
  { name: 'Povidone Iodine 10% 30 ml (Povidine)', unit: 'ขวด (30 ml.)', dosageForm: 'Solution', route: 'topical', reqCategory: 'external', had: false, whCode: '1300398' },
  { name: 'ยาหอมนวโกฐ ตราโพธิ์ทอง 200 mg.', unit: 'เม็ด', dosageForm: 'Tablet', route: 'oral', reqCategory: 'tab', had: false, whCode: '1600310' },
];

// Added by add-missing-meds-2026-10.mjs with floorMin: 0 (see the header).
export const OCT_MEDS = [
  'Amikacin sulfate 500 mg/2ml', 'Bemiparin 5,000 IU', 'Meropenem 1 g.', 'Piperacillin + Tazobactam (Tazocin) 4.5 g.', 'KY Jelly 50 g.',
];

/** Compare names ignoring case, spacing and punctuation, so "Levetiracetam 500 mg" matches "Levetiracetam 500 mg." */
/** Distinguishing words of a drug name (first two Latin/Thai words ≥ 4 chars, minus generic form words) for the "already in app" hint. */
export const keyWords = (name) => (String(name).match(/[A-Za-z]{4,}|[ก-๙]{3,}/g) || [])
  .filter((w) => !['syrup', 'injection', 'tablet', 'human', 'immunoglobulin'].includes(w.toLowerCase())).slice(0, 2).map((w) => w.toLowerCase());
export const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ก-๙]+/g, '');

async function main() {
  const confirm = process.argv.includes('--confirm');
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) {
    console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set. See this file\'s header comment for how to run it.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(keyJson);
  initializeApp({ credential: cert(serviceAccount) });
  const db = getFirestore();

  console.log(confirm ? 'WRITING (live)' : 'DRY RUN (pass --confirm to actually write)');
  console.log(`Project: ${serviceAccount.project_id}\n`);

  const medsSnap = await db.collection('meds').get();
  const meds = medsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const toAdd = [];
  console.log('New meds:');
  for (const m of NEW_MEDS) {
    const dup = meds.find((x) => nameKey(x.name) === nameKey(m.name));
    if (dup) { console.log(`  already exists (${dup.code}${dup.active === false ? ', inactive' : ''}) — skipped: ${m.name}`); continue; }
    console.log(`  + ${m.name}  (${m.unit}, route "${m.route}", reqCategory "${m.reqCategory}"${m.had ? ', HAD' : ''}${m.whCode ? `, whCode "${m.whCode}"` : ''})`);
    // Show same-drug neighbours already in the app (active or not) so a duplicate / "just reactivate it" case is seen BEFORE --confirm.
    const similar = meds.filter((x) => (m.whCode && x.whCode === m.whCode) || keyWords(m.name).some((w) => nameKey(x.name).includes(w)));
    for (const x of similar.slice(0, 5)) console.log(`      already in app: ${x.code}  ${x.name}  [${x.active === false ? 'ปิดใช้งาน' : 'ใช้งาน'}]`);
    toAdd.push(m);
  }

  const fixes = [];
  console.log('\nfloorMin 0 left by the 2026-10 script (will be unset → automatic Min):');
  for (const n of OCT_MEDS) {
    const med = meds.find((x) => nameKey(x.name) === nameKey(n));
    if (!med) { console.log(`  not found: ${n}`); continue; }
    if (med.floorMin === 0) { console.log(`  ${med.code}  ${med.name}`); fixes.push(med); }
    else console.log(`  leave as is (floorMin ${med.floorMin === undefined ? 'already automatic' : 'set by hand'}): ${med.name}`);
  }

  if (!confirm) { console.log('\nRe-run with --confirm to actually write these.'); return; }

  for (const med of fixes) await db.collection('meds').doc(med.id).update({ floorMin: FieldValue.delete() });
  console.log(`\nUnset floorMin on ${fixes.length} med(s).`);

  const seqRef = db.collection('meta').doc('medSeq');
  const added = [];
  for (const m of toAdd) {
    const code = await db.runTransaction(async (trx) => {
      const seqSnap = await trx.get(seqRef);
      let next;
      if (seqSnap.exists) next = seqSnap.data().next || 1;
      else {
        let max = 0;
        for (const existing of meds) { const mm = /^MED-(\d+)$/.exec(existing.code || ''); if (mm) max = Math.max(max, parseInt(mm[1], 10)); }
        next = max + 1;
      }
      trx.set(seqRef, { next: next + 1 }, { merge: true });
      const c = 'MED-' + String(next).padStart(4, '0');
      trx.set(db.collection('meds').doc(), {
        code: c, name: m.name, unit: m.unit, dosageForm: m.dosageForm,
        price: 0, had: m.had, active: true,
        parSub: 0, parFloor: 0, floor: 0,
        bin: '',
        used30: 0, usedPrev30: 0, volatility: 1.1, lastCountTs: Date.now(),
        ward: 'opd', noSubstock: false,
        route: m.route, reqCategory: m.reqCategory,
        ...(m.whCode ? { whCode: m.whCode } : {}),
      });
      return c;
    });
    added.push(`${code}  ${m.name}`);
  }
  console.log(`Added ${added.length} new med(s):`);
  for (const c of added) console.log(`  ${c}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('Failed:', err); process.exit(1); });
}
