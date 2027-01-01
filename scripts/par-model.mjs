// The nightly Min/Max model — run by scripts/recompute-usage-stats.mjs once the usage figures are saved and before the weekly update reads them.
// src/utils/parModel.ts has the model, why it looks the way it does and what it scored on the real history.
import { loadAppModule } from './auto-par.mjs';

/** `drugs` = { med, key } for every active drug, `perDay` = key → ISO weekday → units used (refill intervals). Writes Med.parForecast where it changed and
 * meta/settings.parModel (how the model did lately). Returns the line to log — counts only, this log is public. */
export async function runParModel(db, drugs, perDay, effectiveLeadTimeDays, now, remove) {
  const settingsRef = db.collection('meta').doc('settings');
  const st = (await settingsRef.get()).data() || {};
  const floorDays = typeof st.parFloorCoverDays === 'number' ? st.parFloorCoverDays : 4;
  const subDays = Math.max(typeof st.parSubCoverDays === 'number' ? st.parSubCoverDays : 28, effectiveLeadTimeDays || 0);
  const M = await loadAppModule('src/utils/parModel.ts');
  const { weekdayProfile } = await loadAppModule('src/utils/dayPar.ts');
  const { days, seriesOf } = M.modelSeries(perDay);
  const { forecasts, info } = M.buildParModel(drugs.map(({ med, key }) => ({ id: med.id, price: Number(med.price) || 0, highAlert: !!med.had, hasSubstock: !med.noSubstock, series: seriesOf(key) })), floorDays, subDays);
  // Shelf Min/Max by weekday (src/utils/dayPar.ts): only where a substock can refill the shelf each morning.
  const cover = Math.max(1, Math.min(10, Math.round(floorDays)));
  let byWeekday = 0;
  for (const { med, key } of drugs) {
    const f = forecasts.get(med.id), w = f && !med.noSubstock ? weekdayProfile(seriesOf(key), days) : null;
    if (w) { f.wd = { ...w, cover }; byWeekday++; }
  }
  const writes = [];
  for (const { med } of drugs) {
    const f = forecasts.get(med.id) ?? null;
    if (JSON.stringify(f) === JSON.stringify(orderedLike(f, med.parForecast))) continue;
    writes.push([med.id, f ?? remove]);
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [id, f] of writes.slice(i, i + 400)) batch.update(db.collection('meds').doc(id), { parForecast: f });
    await batch.commit();
  }
  await settingsRef.set({ parModel: { ...info, at: now } }, { merge: true });
  const pct = (b) => (b && b.n ? Math.round((100 * b.ok) / b.n) + ' %' : '–');
  return `✓ Min/Max model: ${forecasts.size} med(s) from ${info.days} business day(s), ${byWeekday} by weekday, ${writes.length} written; enough in the last weeks: shelf ${pct(info.check?.shelf)}, substock ${pct(info.check?.sub)}.`;
}

/** What really left each substock (src/utils/substockOutflow.ts), the third source behind the substock Max. Until Jan 2027 only a button in the settings worked it out,
 * so the figures stood still. Returns the line to log — counts only, this log is public. */
export async function runOutflow(db, meds, rows, now, remove) {
  const O = await loadAppModule('src/utils/substockOutflow.ts');
  const found = O.substockOutflow(rows, now), writes = [];
  for (const m of meds) {
    const w = O.outflowUpdate(m.outflow, m.noSubstock ? undefined : found.get(m.id), now);
    if (w) writes.push([m.id, w === 'clear' ? remove : w]);
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [id, outflow] of writes.slice(i, i + 400)) batch.update(db.collection('meds').doc(id), { outflow });
    await batch.commit();
  }
  return `✓ Substock outflow: ${found.size} med(s) measured, ${writes.length} written.`;
}

/** Firestore gives a map back with its keys in another order: put them in the model's order before comparing. A key the new forecast no longer has (`wd`) stays, so it counts as a change. */
function orderedLike(f, stored) {
  if (!stored || typeof stored !== 'object') return null;
  if (!f) return stored;
  const pick = (like, v) => (like && typeof like === 'object' && !Array.isArray(like) && v && typeof v === 'object' ? Object.fromEntries([...Object.keys(like), ...Object.keys(v).filter((k) => !(k in like))].map((k) => [k, pick(like[k], v[k])])) : v);
  return pick(f, stored);
}
