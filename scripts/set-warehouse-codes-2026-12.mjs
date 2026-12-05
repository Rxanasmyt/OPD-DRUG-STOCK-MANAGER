#!/usr/bin/env node
// One-time data fix for a real request (2026-12): "ใส่รหัสคลังยาให้ครบทุกตัวในแอพ".
// Source = the four FY70 requisition sheets (ยาเม็ด / ยาน้ำ / ยาใช้ภายนอก / ยาฉีด, 300 rows). The first reconciliation (scripts/backfill-warehouse-codes.mjs)
// already filled 222 active meds; this fills the rest that can be paired by hand-checking the app's med list (CSV export, 446 meds) against the sheets,
// because the automatic matcher refuses anything where name/strength wording differs. Pairing is by the app's own med code (MED-NNNN), never by name alone.
//
// Two tiers, so nothing doubtful is written silently:
//   SURE   — same drug AND same strength/pack (only wording differs, e.g. "CEFTRIAZONE(CEF-3) - PL 1 g. Vial" vs sheet "Ceftriaxone sodium 1 g").
//   REVIEW — same drug but something differs (strength, pack, brand, CR/plain), the med is switched off (code is stored for when it is switched on
//            again), or the sheet itself gives one code to two drugs (the app already allows a shared code: 1100244 is on NaCl tab + Sodium bicarbonate).
//            Written only with --include-review, after the dry run has been read.
// Never overwritten: a med that already has a whCode is skipped (and reported if it differs). Not written because there is nothing to write: meds the
// sheets do not list (TB/HIV programme drugs, antivenoms, OPV …) and sheet rows with no code (Levetiracetam, Cefalexin 125, Bemiparin 7,500, HRIG, Povidine
// pack, Hepatitis B vaccine, UNISON) — those codes have to come from the warehouse.
//
// SAFETY: dry run by default. Usage:
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/set-warehouse-codes-2026-12.mjs
//   FIREBASE_SERVICE_ACCOUNT_KEY="$(cat serviceAccountKey.json)" node scripts/set-warehouse-codes-2026-12.mjs --confirm [--include-review]

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// [med code, warehouse code, text the med's name must still contain (guards against a changed/renumbered med), sheet row]
export const SURE = [
  ['MED-0580', '1600315', 'สหัสธารา', 'สหัสธารา 500 mg.'],
  ['MED-0564', '1600317', 'ห้าราก', 'ยาแคปซูลห้าราก 300 mg.'],
  ['MED-0454', '1500232', 'salbutamol', 'Salbutamol MDI 100 mcg/dose'],
  ['MED-0149', '1300236', 'concon', 'CONCON salicylic+lactic'],
  ['MED-0064', '1400031', 'atropine', 'Atropine SO4 0.6 mg/1 ml'],
  ['MED-0468', '1400246', 'bicarbonate', 'Sodium bicarbonate 7.5% 50 ml'],
  ['MED-0570', '1600299', 'ชมพูทวีป', 'ยาปราบชมพูทวีป 500 mg.'],
  ['MED-0561', '1600302', 'เขียวหอม', 'ยาเขียวหอม 25 g'],
  ['MED-0272', '1500328', 'hista-oph', 'HISTA-OPH'],
  ['MED-0457', '1500237', 'seretide accuhaler', 'Seretide accuhaler 60 dose'],
  ['MED-0481', '1500401', 'symbicort', 'Symbicort'],
  ['MED-0512', '1300392', 'triamcinolone', 'Triamcinolone oral paste 0.1%'],
  ['MED-0553', '1600402', 'ไพล', 'น้ำมันไพล'],
  ['MED-0001', '1400003', 'adenosine', 'Adenosine 6 mg/2 ml (= 3 mg/ml)'],
  ['MED-0118', '1400049', 'ceftriazone', 'Ceftriaxone 1 g'],
  ['MED-0152', '1400057', 'cpm', 'Chlorpheniramine inj 10 mg/ml'],
  ['MED-0202', '1400266', 'dt vaccine', 'dT vaccine'],
  ['MED-0239', '1400109', 'fluphenazine', 'Fluphenazine decanoate 25 mg/ml'],
  ['MED-0247', '1400111', 'furosemide', 'Furosemide inj 20 mg/2 ml (= 10 mg/ml, 2 ml)'],
  ['MED-0178', '1400082', 'dextrose', 'Glucose 50%'],
  ['MED-0284', '1400137', 'hyoscine', 'Hyoscine inj 20 mg/ml'],
  ['MED-0221', '1400405', 'etonorgestrel', 'Implanon'],
  ['MED-0252', '1400142', 'gensulin', 'Insulin NPH 1000 u/10 ml'],
  ['MED-0354', '1400329', 'mixtard', 'Insulin Mixtard penfill 30/70'],
  ['MED-0443', '1400143', 'regular insulin', 'Insulin Regular RI'],
  ['MED-0353', '1400144', 'mixed insulin', 'Insulin RI 30% + NPH 70% 10 ml'],
  ['MED-0320', '1400155', 'lidocaine', 'Lidocaine HCl 2%'],
  ['MED-0372', '1400185', 'naloxone', 'Naloxone 0.4 mg/ml'],
  ['MED-0010', '1400416', 'nicardipine', 'Nicardipine inj 10 mg/10 ml'],
  ['MED-0011', '1400391', 'norepinephrine', 'Norepinephrine (Levophed) 1 mg/ml'],
  ['MED-0214', '1400430', 'erig', 'ERIG 400 U/2 ml'],
  ['MED-0491', '1400262', 'terbutaline', 'Terbutaline inj 0.5 mg/ml'],
  ['MED-0533', '1400283', 'vitamin k1', 'Vitamin K1 1 mg/0.5 ml'],
];

// [med code, warehouse code, name guard, sheet row, why it needs a human look]
export const REVIEW = [
  ['MED-0497', '1100267', 'theophylline', 'Theophylline CR 200 mg.', 'sheet says CR, HOSxP/app name is plain Theophylline 200 mg (only one in HOSxP)'],
  ['MED-0555', '1600119', 'มะขามแขก', 'ใบมะขามแขก 450 mg.', 'strength 450 on the sheet, 400 in HOSxP'],
  ['MED-0558', '1600396', 'ฟ้าทะลายโจร', 'ฟ้าทะลายโจร 450 mg', 'strength 450 on the sheet, 500 mg in HOSxP'],
  ['MED-0575', '1600310', 'นวโกฐ', 'ยาหอมนวโกฐตราโพธิ์ทอง 200 mg.', 'sheet brand โพธิ์ทอง, HOSxP tablet is ตราธงทอง'],
  ['MED-0038', '1200010', 'alum milk', 'ALUM milk 220+120 mg.', 'composition differs (HOSxP 306+100+20 mg)'],
  ['MED-0560', '1600304', 'มะขามป้อม', 'ยาแก้ไอมะขามป้อม 60 ml', 'sheet 60 ml bottle, HOSxP 120 มล.'],
  ['MED-0056', '1300027', 'aromatic ammonia', 'Aromatic ammonia 15 ml', 'sheet 15 ml, HOSxP 30 ml'],
  ['MED-0458', '1500400', 'seretide evohaler', 'Seretide evohaler 100 dose', 'sheet 100 dose, HOSxP 120 dose'],
  ['MED-0005', '1400420', 'heparin', 'Heparin 25000 iu', 'equals 5 ml × 5000 units/ml only if the app vial is 5 ml'],
  ['MED-0052', '1400127', 'anti-d', 'Anti-D 750 IU', 'sheet 750 IU, HOSxP 300 mcg/2 ml (≈1500 IU)'],
  // switched off in the app — the code is stored so it is ready when the med is switched on again
  ['MED-0360', '1100164', 'morphine 10 mg', 'Morphine 10 mg ir', 'med is switched off'],
  ['MED-0385', '1200397', 'nystatin', 'Nystatin BP 12 ml', 'med is switched off; HOSxP size is "1 ml."'],
  ['MED-0480', '1200406', 'swiff', 'Swiff 90 ml', 'med is switched off'],
  ['MED-0492', '1500324', 'terramycin', 'Terramycin eye oint 5 g', 'med is switched off; sheet 5 g, HOSxP 3 g'],
  ['MED-0577', '1600314', 'ลูกประคบ', 'ลูกประคบสมุนไพร 200 g', 'med is switched off'],
  ['MED-0276', '1400415', 'albumin', 'Albumin 20% 50 ml', 'med is switched off'],
  ['MED-0268', '1400429', 'hbig', 'HBIG 180 U/ml', 'med is switched off; HOSxP 100 u/0.5 ml'],
  ['MED-0321', '1400157', 'lidocaine+adrenaline', 'Lidocaine 2% + Epinephrine 50 ml', 'med is switched off'],
  ['MED-0012', '1400205', 'pethidine', 'Pethidine 50 mg/ml', 'med is switched off'],
  // the sheet gives ONE code to two different drugs — both get it (the app already shares 1100244 this way)
  ['MED-0107', '1400091', 'calcium gluconate', 'Calcium gluconate', 'sheet code 1400091 is shared with Digoxin inj'],
  ['MED-0188', '1400091', 'digoxin', 'Digoxin inj 0.25 mg/ml', 'sheet code 1400091 is shared with Calcium gluconate'],
  ['MED-0346', '1400172', 'methylergometrine', 'Methylergometrine (Methergine) 0.2 mg/ml', 'sheet code 1400172 is shared with Meropenem (MED-0589 already has it)'],
  ['MED-0515', '1400276', 'tuberculin', 'Tuberculin PPD', 'sheet code 1400276 is shared with Tetracaine (series 14… = injections, so it fits Tuberculin)'],
  ['MED-0121', '1500055', 'chloramphenicol ear', 'Chloramphenicol ear drop 1%', 'sheet code 1500055 is shared with the eye ointment (MED-0123 already has it)'],
  ['MED-0051', '1300240', 'anoro', 'Anoro 62.5/25 mcg', 'sheet code 1300240 is shared with Silver sulfadiazine (MED-0461 already has it)'],
];

async function main() {
  const confirm = process.argv.includes('--confirm');
  const includeReview = process.argv.includes('--include-review');
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) {
    console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set. See this file\'s header comment for how to run it.');
    process.exit(1);
  }
  const serviceAccount = JSON.parse(keyJson);
  initializeApp({ credential: cert(serviceAccount) });
  const db = getFirestore();
  console.log(confirm ? 'WRITING (live)' : 'DRY RUN (pass --confirm to actually write)');
  console.log(`Project: ${serviceAccount.project_id}   tiers: SURE${includeReview ? ' + REVIEW' : ' (REVIEW listed only — add --include-review to write it)'}\n`);

  const snap = await db.collection('meds').get();
  const byCode = new Map(snap.docs.map((d) => [d.data().code, { id: d.id, ...d.data() }]));
  const writes = [];
  const run = (tier, rows, write) => {
    console.log(`${tier}:`);
    let n = 0;
    for (const [code, wh, guard, sheetRow, why] of rows) {
      const med = byCode.get(code);
      const tag = `${code} ← ${wh}  (sheet: ${sheetRow})${why ? `  [${why}]` : ''}`;
      if (!med) { console.log(`  ✗ no such med — ${tag}`); continue; }
      if (!String(med.name).toLowerCase().includes(guard.toLowerCase())) { console.log(`  ✗ name changed ("${med.name}") — skipped: ${tag}`); continue; }
      if (med.whCode && String(med.whCode).trim() === wh) { console.log(`  = already has it: ${code} ${med.name}`); continue; }
      if (med.whCode && String(med.whCode).trim()) { console.log(`  ! has a DIFFERENT code ${med.whCode} — left alone: ${tag}`); continue; }
      console.log(`  ${write ? '+' : '·'} ${med.name} [${med.active === false ? 'ปิดใช้งาน' : 'ใช้งาน'}]  ←  ${wh}${why ? `   (${why})` : ''}`);
      if (write) writes.push({ id: med.id, wh });
      n++;
    }
    console.log(`  → ${n} med(s)\n`);
  };
  run('SURE', SURE, true);
  run('REVIEW', REVIEW, includeReview);

  if (!confirm) { console.log('Re-run with --confirm to actually write.'); return; }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 400)) batch.update(db.collection('meds').doc(w.id), { whCode: w.wh });
    await batch.commit();
  }
  console.log(`Wrote whCode on ${writes.length} med(s).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('Failed:', err); process.exit(1); });
}
