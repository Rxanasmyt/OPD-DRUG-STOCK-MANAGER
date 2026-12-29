// Shelf Min of today for the server's reports, by the app's own rule (selectors.ts shelfMinOf): a drug clearly used more on some weekdays has another Min each day,
// and the message must list exactly the drugs the refill screen lists.
import { loadAppModule } from './auto-par.mjs';

/** The same drugs with `todayMin` set on those that have a weekday profile. Whatever goes wrong, the report still goes out — on the week's Min. */
export async function withTodayMin(meds, now = Date.now()) {
  if (!meds.some((m) => m.parForecast?.wd)) return meds;
  try {
    const { shelfMinOf } = await loadAppModule('src/store/selectors.ts');
    return meds.map((m) => (m.parForecast?.wd ? { ...m, todayMin: shelfMinOf(m, now) } : m));
  } catch (e) {
    console.error("could not work out today's shelf Min, using the week's:", e.message || e);
    return meds;
  }
}
/** `weekMin` = the caller's own floorMinOf(m). */
export const todayMinOr = (m, weekMin) => (typeof m.todayMin === 'number' ? m.todayMin : weekMin);
