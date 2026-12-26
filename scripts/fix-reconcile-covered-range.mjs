#!/usr/bin/env node
// One-off repair for a HOSxP reconcile batch saved under the wrong covered date range. txs are immutable for every app user (firestore.rules:
// `allow update: if false`), so this runs with the service account from GitHub Actions (.github/workflows/fix-reconcile-covered-range.yml).
// Real case: the 4–7 Dec 2026 file was named "4-7-12", read as 2012-07-04 (fixed in 3.365.2), and its 180 reconcile_hosxp rows carry
// coveredFrom/coveredTo 2012-07-04 — invisible to the usage analysis and the reconcile calendar.
// Changes ONLY coveredFrom/coveredTo of reconcile_hosxp rows that match the bad range AND were saved on BATCH_DATE (Bangkok), plus the covered
// range inside that day's 'hosxp_day_report' audit entries. Stock quantities are not touched. Dry run unless APPLY=true. Prints counts only —
// the repository is public, so no drug names go into the Actions log.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const APP_LIVE_FROM_ISO = '2026-08-25';
const BKK = 7 * 3600000;

/** Validates the inputs; returns an error message or null. */
export function checkInputs({ badFrom, badTo, newFrom, newTo, batchDate, todayIso }) {
  for (const [k, v] of Object.entries({ badFrom, badTo, newFrom, newTo, batchDate })) if (!ISO.test(v || '')) return k + ' must be YYYY-MM-DD';
  if (badFrom > badTo || newFrom > newTo) return 'from must not be after to';
  if (newFrom < APP_LIVE_FROM_ISO) return 'new range starts before the app went live (' + APP_LIVE_FROM_ISO + ')';
  if (newTo >= todayIso) return 'new range must end before today';
  if (newTo >= batchDate) return 'new range must end before the day the batch was saved';
  if (badFrom === newFrom && badTo === newTo) return 'nothing to change';
  return null;
}

/** The day report's note with its covered range (summary line and line 2) moved from the bad range to the new one, or null if it is not that range. */
export function rewriteDayReportNote(note, badFrom, badTo, newFrom, newTo) {
  const lines = String(note || '').split('\n');
  if ((lines[1] || '').trim() !== badFrom + '..' + badTo) return null;
  lines[1] = newFrom + '..' + newTo;
  lines[0] = lines[0].replace(badFrom + '..' + badTo, newFrom + '..' + newTo);
  return lines.join('\n');
}

const overlaps = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;

export async function main() {
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) { console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set.'); process.exit(1); }
  const e = process.env;
  const inp = { badFrom: e.BAD_FROM, badTo: e.BAD_TO, newFrom: e.NEW_FROM, newTo: e.NEW_TO, batchDate: e.BATCH_DATE, todayIso: new Date(Date.now() + BKK).toISOString().slice(0, 10) };
  const bad = checkInputs(inp);
  if (bad) { console.error('Refused: ' + bad + '. Nothing changed.'); process.exit(1); }
  const apply = e.APPLY === 'true';
  const expect = e.EXPECT_COUNT ? Number(e.EXPECT_COUNT) : null;
  const actor = String(e.GITHUB_ACTOR || 'local').slice(0, 60);

  initializeApp({ credential: cert(JSON.parse(keyJson)) });
  const db = getFirestore();
  const dayStart = Date.parse(inp.batchDate + 'T00:00:00+07:00'), dayEnd = dayStart + 86400000;

  const rows = (await db.collection('txs').where('coveredFrom', '==', inp.badFrom).get()).docs
    .filter((d) => { const x = d.data(); return x.type === 'reconcile_hosxp' && x.coveredTo === inp.badTo && x.ts >= dayStart && x.ts < dayEnd; });
  console.log('reconcile_hosxp rows with ' + inp.badFrom + '..' + inp.badTo + ' saved on ' + inp.batchDate + ': ' + rows.length);
  if (!rows.length) { console.error('Nothing matched. Nothing changed.'); process.exit(1); }
  if (expect != null && rows.length !== expect) { console.error('Expected ' + expect + ' rows, found ' + rows.length + ' — refusing. Nothing changed.'); process.exit(1); }

  // never pile a second import on days another batch already covers
  const near = await db.collection('txs').where('ts', '>=', Date.parse(inp.newFrom + 'T00:00:00+07:00') - 30 * 86400000).get();
  const clash = near.docs.filter((d) => { const x = d.data(); return x.type === 'reconcile_hosxp' && typeof x.coveredFrom === 'string' && typeof x.coveredTo === 'string' && !(x.coveredFrom === inp.badFrom && x.coveredTo === inp.badTo) && overlaps(x.coveredFrom, x.coveredTo, inp.newFrom, inp.newTo); });
  if (clash.length) { console.error(clash.length + ' other reconcile rows already cover part of ' + inp.newFrom + '..' + inp.newTo + ' — refusing. Nothing changed.'); process.exit(1); }

  const reports = (await db.collection('auditLog').where('ts', '>=', dayStart).where('ts', '<', dayEnd).get()).docs
    .filter((d) => d.data().type === 'hosxp_day_report')
    .map((d) => ({ ref: d.ref, note: rewriteDayReportNote(d.data().note, inp.badFrom, inp.badTo, inp.newFrom, inp.newTo) }))
    .filter((r) => r.note != null);
  console.log('hosxp_day_report entries to move: ' + reports.length);

  if (!apply) { console.log('DRY RUN — re-run with apply ticked to write. Nothing changed.'); return; }
  for (let i = 0; i < rows.length; i += 400) {
    const batch = db.batch();
    rows.slice(i, i + 400).forEach((d) => batch.update(d.ref, { coveredFrom: inp.newFrom, coveredTo: inp.newTo }));
    await batch.commit();
  }
  // the packed history (src/utils/txArchive.ts) still holds the old dates, and its nightly check only counts rows: drop it, it is rebuilt from txs tonight
  for (const d of (await db.collection('txArchive').get()).docs) await d.ref.delete();
  for (const r of reports) await r.ref.update({ note: r.note });
  await db.collection('auditLog').add({
    type: 'reconcile_range_fixed',
    by: 'GitHub Actions (' + actor + ')',
    ts: Date.now(),
    note: 'แก้ช่วงวันที่ของรอบตัดยอด HOSxP ' + rows.length + ' รายการ (บันทึกเมื่อ ' + inp.batchDate + ') จาก ' + inp.badFrom + '..' + inp.badTo + ' เป็น ' + inp.newFrom + '..' + inp.newTo + ' — ไม่เปลี่ยนยอดสต็อก',
  });
  console.log('Updated ' + rows.length + ' rows and ' + reports.length + ' day reports to ' + inp.newFrom + '..' + inp.newTo + '.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('Failed:', err && err.message ? err.message : err); process.exit(1); });
}
