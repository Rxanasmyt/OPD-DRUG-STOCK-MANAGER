// The weekly automatic Min/Max/par update — run by scripts/recompute-usage-stats.mjs right after it has refreshed the usage figures.
// Real-world request: "อยากให้ min max อัพเดตโดยอัตโนมัติ โดยที่ไม่ต้องมานั่งกดค่าแนะนำ".
/** The app's own TypeScript, bundled on the spot: the weekly Min/Max update must use exactly the formula the app shows, not a copy of it. */
export async function loadAppModule(entry) {
  const { build } = await import('esbuild');
  const r = await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error', define: { 'import.meta.env': '{}' } });
  return import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
}

/** The weekly Min/Max/par update (src/utils/autoPar.ts has the rules and why). Returns the line to log — counts only, this log is public. */
export async function runAutoPar(db, coveredDays, effectiveLeadTimeDays, now) {
  const settingsRef = db.collection('meta').doc('settings');
  const st = (await settingsRef.get()).data() || {};
  if (st.autoPar === false) return '– Automatic Min/Max: switched off.';
  const A = await loadAppModule('src/utils/autoPar.ts');
  if (!A.autoParDue(st.autoParAt, now)) return '– Automatic Min/Max: already done this week.';
  const problem = A.autoParDataProblem(coveredDays, now);
  if (problem) { // tried again every night until the missing files are in
    await settingsRef.set({ autoParLast: { at: now, changed: 0, up: 0, down: 0, limited: 0, problem } }, { merge: true });
    return '– Automatic Min/Max: held back, HOSxP days missing.';
  }
  const floorDays = typeof st.parFloorCoverDays === 'number' ? st.parFloorCoverDays : 4;
  const subDays = Math.max(typeof st.parSubCoverDays === 'number' ? st.parSubCoverDays : 28, effectiveLeadTimeDays || 0);
  const meds = (await db.collection('meds').get()).docs.map((d) => ({ ...d.data(), id: d.id })); // read again: the figures above were just written
  const changes = meds.map((m) => A.autoParChange(m, floorDays, subDays)).filter(Boolean);
  for (let i = 0; i < changes.length; i += 200) {
    const batch = db.batch();
    for (const { med: m, before, after } of changes.slice(i, i + 200)) {
      const fields = Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== before[k]));
      batch.update(db.collection('meds').doc(m.id), { ...fields, floorMin: after.floorMin });
      batch.set(db.collection('parAdjustments').doc(), {
        medId: m.id, medName: m.name, category: m.category || 'other',
        beforeFloor: before.parFloor, beforeSub: before.parSub, beforeMin: before.floorMin, afterFloor: after.parFloor, afterSub: after.parSub, afterMin: after.floorMin,
        used30AtAdjust: m.used30 || 0, usedPrev30AtAdjust: m.usedPrev30 || 0, adjustedAt: now, adjustedBy: A.AUTO_PAR_BY,
      });
    }
    await batch.commit();
  }
  const run = A.summarizeAutoPar(changes, now);
  await settingsRef.set({ autoParAt: now, autoParLast: run }, { merge: true });
  if (run.changed) await db.collection('auditLog').add({ type: 'par_updated', ts: now, by: A.AUTO_PAR_BY, note: 'ปรับ Min/Max อัตโนมัติประจำสัปดาห์ ' + run.changed + ' รายการ (เพิ่ม ' + run.up + ' · ลด ' + run.down + ')' });
  return `✓ Automatic Min/Max: ${run.changed} med(s) changed (${run.up} up, ${run.down} down, ${run.limited} limited).`;
}
