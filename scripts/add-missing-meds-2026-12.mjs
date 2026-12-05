#!/usr/bin/env node
// One-time data fix for a real request (2026-12): "ตรวจสอบว่ายาตัวใดที่ยังไม่มีในแอพ" against the four FY70 requisition sheets
// (ยาเม็ด / ยาน้ำ / ยาใช้ภายนอก / ยาฉีด), then "ยาไหนที่ยังกำกวมให้ยึดชื่อยา/ขนาดยาตามไฟล์ HOSxP".
// HOSxP formulary = src/data/med_list.csv (the seed the app is built from). Where the sheet and HOSxP disagree, HOSxP wins:
//   ADDED (HOSxP lists the product, the app never had it live):
//   • Levetiracetam (Keppra) 500 mg. เม็ด     — HOSxP row "Levetiracetam(Keppra) … 500 mg. เม็ด" (only tagged "ไม่มียานี้ใน รพ.", so it was left out of the app)
//   • Bemiparin 7,500 IU                      — HOSxP "Bemiparin … 7500 IU/0.3 ml Syringe" (the 5,000 IU syringe was added by the 2026-10 script)
//   NOT ADDED any more (sheet row differs from HOSxP — resolve with the pharmacy, then use the app's own screens):
//   • HRIG 400 U/2 ml     — HOSxP's HRIG is 150 iu/ml and already exists as MED-0275 (inactive); 400 U/2 ml is the ERIG product (MED-0214, active,
//                           the sheet lists it separately, code 1400430). → reactivate MED-0275 if HRIG is really stocked.
//   • Cefalexin syrup 125 mg/5 ml — HOSxP only has 250 mg/5 ml (MED-0113 active). Sheet row has no warehouse code.
//   • Povidine 30 ml (1300398)    — HOSxP only has Betadine 15 ml (MED-0088) and Povidone Iodine 450 ml (MED-0423); no 30 ml, and the sheet's own
//                                   unit column says "Amphule (10 ml.)". Do not guess a size.
//   • ยาหอมนวโกฐ โพธิ์ทอง 200 mg. (1600310) — HOSxP's tablet is "ตราธงทอง 200 ม.ก." (MED-0575, active). Confirm it is the same product, then set whCode 1600310 on it.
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
  { name: 'Levetiracetam (Keppra) 500 mg.', unit: 'เม็ด', dosageForm: 'Tablet', route: 'oral', reqCategory: 'tab', had: false },
  { name: 'Bemiparin 7,500 IU', unit: 'Syringe', dosageForm: 'Injection', route: 'injection', reqCategory: 'injection', had: true },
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
