// Keeps how well Min/Max did, week by week — run by scripts/recompute-usage-stats.mjs after the weekly update. src/utils/parHistory.ts has the rules.
import { loadAppModule } from './auto-par.mjs';

/** `drugs` = { med, key } for every active drug, `perDay` = key → ISO weekday → units used. Reads one document, once a week the drugs' present Max,
 * and the change records only the very first time. Returns the line to log — counts only, this log is public. */
export async function runParHistory(db, drugs, perDay, effectiveLeadTimeDays, now) {
  const [P, M, A] = await Promise.all(['src/utils/parHistory.ts', 'src/utils/parModel.ts', 'src/utils/autoPar.ts'].map(loadAppModule));
  const ref = db.collection('meta').doc('parHistory'), st = (await db.collection('meta').doc('settings').get()).data() || {};
  const snap = await ref.get(), old = P.readParHistory(snap.data());
  const { days, seriesOf } = M.modelSeries(perDay);
  if (!days.length) return '– Min/Max history: no dispensing yet.';
  const week = new Date(A.weekStart(now) + 7 * 3600000).toISOString().slice(0, 10), changed = (st.autoParLast || {}).at === now;
  // the drugs are read again only when the week's figures are to be remembered: the weekly update may have changed them a moment ago
  const set = !old || changed || !old.max[week] ? new Map((await db.collection('meds').get()).docs.map((d) => [d.id, d.data()])) : new Map();
  const input = {
    week, changed,
    now: Object.fromEntries(drugs.map(({ med }) => { const m = set.get(med.id) || med; return [med.id, [Number(m.parFloor) || 0, Number(m.parSub) || 0]]; })),
    drugs: drugs.map(({ med, key }) => ({ id: med.id, price: Number(med.price) || 0, hasSubstock: !med.noSubstock, series: seriesOf(key) })), days,
    floorDays: typeof st.parFloorCoverDays === 'number' ? st.parFloorCoverDays : 4,
    subDays: Math.max(typeof st.parSubCoverDays === 'number' ? st.parSubCoverDays : 28, effectiveLeadTimeDays || 0),
  };
  const next = old ? P.nextParHistory(old, input) : P.seedParHistory((await db.collection('parAdjustments').get()).docs.map((d) => d.data()), input);
  const packed = P.packParHistory(next), was = snap.data() || {};
  if (packed.weeks !== was.weeks || packed.max !== was.max || packed.since !== was.since) await ref.set(packed);
  const last = next.weeks.filter((k) => k.shelf[1] > 0).at(-1);
  return `✓ Min/Max history: ${next.weeks.length} week(s)${last ? `, the latest with figures: shelf Max enough for ${Math.round((100 * last.shelf[0]) / last.shelf[1])} %` : ''}.`;
}
