// Shared MOPH Notify helpers (LINE group via the "หมอพร้อม" bot) — used by notify-low-stock.mjs, notify-hosxp-missing.mjs and
// notify-alert.mjs. API: POST https://morpromt2f.moph.go.th/api/notify/send with headers client-key / secret-key and body { messages }.
// Success = HTTP 2xx AND message_code 200 (wrong keys / bad message format come back as `message_code: 401` in the body).
export const APP_URL = 'https://rxanasmyt.github.io/OPD-DRUG-STOCK-MANAGER/';

export async function mophNotify(clientKey, secretKey, messages) {
  const res = await fetch('https://morpromt2f.moph.go.th/api/notify/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'client-key': clientKey, 'secret-key': secretKey },
    body: JSON.stringify({ messages }),
    // A hung connection must fail the run (red, stamped "failed") instead of sitting until the job's own 60-minute timeout — by then a
    // time-boxed report is long past its useful window and the fallback trigger may already have sent it.
    signal: AbortSignal.timeout(30000),
  });
  const raw = await res.text().catch(() => '');
  let code;
  try { code = JSON.parse(raw).message_code; } catch { /* non-JSON body */ }
  if (!res.ok || (code !== undefined && Number(code) !== 200)) {
    throw new Error(`MOPH Notify failed: ${res.status} — ${raw.slice(0, 200)}`);
  }
}

const grad = (c1, c2) => ({ type: 'linearGradient', angle: '135deg', startColor: c1, endColor: c2 });

/** A single coloured alert card (Flex). `tone`: 'red' | 'orange' | 'teal'. */
export function alertFlex({ icon, title, lines, tone = 'red', buttonLabel = 'เปิดแอปสต็อกยา', buttonUri = APP_URL, footnote }) {
  const t = { red: ['#FF5F6D', '#B71C1C', '#FFEBEE'], orange: ['#FFA040', '#E65100', '#FFF3E0'], teal: ['#02B0AE', '#004C4B', '#E1F7F6'] }[tone] || ['#FF5F6D', '#B71C1C', '#FFEBEE'];
  return {
    type: 'flex',
    altText: `${icon} ${title}`.slice(0, 400),
    contents: {
      type: 'bubble', size: 'mega',
      header: { type: 'box', layout: 'horizontal', paddingAll: '16px', background: grad(t[0], t[1]), contents: [
        { type: 'text', text: icon, size: '3xl', flex: 0, gravity: 'center' },
        { type: 'text', text: title, color: '#FFFFFF', weight: 'bold', size: 'lg', wrap: true, margin: 'md', flex: 1, gravity: 'center' },
      ] },
      body: { type: 'box', layout: 'vertical', paddingAll: '14px', spacing: 'sm', contents: [
        ...lines.map((l) => ({ type: 'text', text: l, size: 'sm', wrap: true, color: '#12211A' })),
        ...(footnote ? [{ type: 'text', text: footnote, size: 'xxs', color: '#8A918B', wrap: true, margin: 'md' }] : []),
      ] },
      ...(buttonUri ? { footer: { type: 'box', layout: 'vertical', contents: [
        { type: 'button', style: 'primary', color: t[1], height: 'sm', action: { type: 'uri', label: buttonLabel, uri: buttonUri } },
      ] } } : {}),
    },
  };
}

/** Send to MOPH when the keys are configured; otherwise just log. Returns true if sent.
 * `required`: a scheduled report/reminder whose ONLY purpose is the message must FAIL (red run) when the keys are missing — a green run that
 * silently sent nothing looks exactly like "working". Failure alerts (notify-alert.mjs) stay optional so they never mask the original failure. */
export async function sendIfConfigured(messages, env = process.env, { required = false } = {}) {
  const k = env.MOPH_NOTIFY_CLIENT_KEY; const s = env.MOPH_NOTIFY_SECRET_KEY;
  if (!k || !s) {
    if (required) throw new Error('MOPH_NOTIFY_CLIENT_KEY / MOPH_NOTIFY_SECRET_KEY are not set (GitHub → Settings → Secrets and variables → Actions).');
    console.log('MOPH_NOTIFY_CLIENT_KEY / MOPH_NOTIFY_SECRET_KEY not set — not sending.'); return false;
  }
  await mophNotify(k, s, messages);
  console.log('MOPH Notify: sent to LINE group.');
  return true;
}

// ---- Exact Thai-time sending --------------------------------------------------------------------------------------------------
// GitHub's `schedule` trigger is UTC and often starts a run several minutes late, so a plain "0 0 * * 1-5" does not deliver at 07:00:00
// Thai time. Instead the workflow starts EARLY (e.g. 06:30) and the script waits here until the exact Bangkok clock time, THEN reads the
// data and sends — so the message goes out on the minute, with data as fresh as the send. A run that starts late simply sends at once.
const BKK_MS = 7 * 3600000;
const DAY_MS = 86400000;
export const bkkStartOfDay = (ms) => Math.floor((ms + BKK_MS) / DAY_MS) * DAY_MS - BKK_MS;

/** Milliseconds from `now` until `HH:MM` Bangkok time today; 0 if already past. null if `hhmm` is not a valid "HH:MM". */
export function msUntilBangkokTime(hhmm, now = Date.now()) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const target = bkkStartOfDay(now) + Number(m[1]) * 3600000 + Number(m[2]) * 60000;
  return Math.max(0, target - now);
}

// ---- Working days ---------------------------------------------------------------------------------------------------------------
// Hand copy of src/utils/thaiHolidays.ts (national holidays + weekend substitution) — src/requisitionRoundsParity.test.ts keeps them identical.
export const FIXED_HOLIDAYS_MMDD = ['01-01', '04-06', '04-13', '04-14', '04-15', '05-04', '06-03', '07-28', '08-12', '10-13', '10-23', '12-05', '12-10', '12-31'];
export const LUNAR_HOLIDAYS = ['2027-02-22', '2027-05-20', '2027-07-19'];
function thaiHolidaysOf(y) {
  const out = new Set(LUNAR_HOLIDAYS.filter((d) => d.startsWith(y + '-')));
  const days = FIXED_HOLIDAYS_MMDD.map((md) => Date.UTC(y, Number(md.slice(0, 2)) - 1, Number(md.slice(3)), 12));
  for (const t of days) out.add(new Date(t).toISOString().slice(0, 10));
  for (const t of days) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) continue;
    let s = t + (w === 6 ? 2 : 1) * 86400000;
    while (out.has(new Date(s).toISOString().slice(0, 10)) || [0, 6].includes(new Date(s).getUTCDay())) s += 86400000;
    out.add(new Date(s).toISOString().slice(0, 10));
  }
  return out;
}
export function isWorkingDay(iso) {
  const w = new Date(Date.parse(iso + 'T12:00:00Z')).getUTCDay();
  return w !== 0 && w !== 6 && !thaiHolidaysOf(Number(iso.slice(0, 4))).has(iso);
}
/** Days off the table does not know (special holidays, a lunar one not listed yet): repo variable HOLIDAYS, comma-separated YYYY-MM-DD. */
export const extraHolidays = (env = process.env) => (env.HOLIDAYS || '').split(',').map((x) => x.trim()).filter(Boolean);
/** The Bangkok day containing `now` is a Saturday, a Sunday or a holiday: nobody is at work, no scheduled message goes out. */
export function isDayOff(now = Date.now(), holidays = extraHolidays()) {
  const iso = new Date(now + BKK_MS).toISOString().slice(0, 10);
  return !isWorkingDay(iso) || holidays.includes(iso);
}

/** Government office hours: working days 08:30–16:30 Bangkok. LINE messages are only sent inside this window (owner's rule). */
export function inOfficeHours(now = Date.now()) {
  const d = new Date(now + BKK_MS);
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return !isDayOff(now) && min >= 8 * 60 + 30 && min <= 16 * 60 + 30;
}

/** Wait until HH:MM Bangkok time (env TARGET_TIME_BKK). No-op when unset (manual runs) or invalid.
 * GitHub's scheduler is often HOURS late for this repo (real runs: a 07:00 job started ~12:16, a 15:00 job started at 00:37 the next night).
 * A late message sent in working hours is still useful; one sent at night is not. So a run that is past the target is sent only while it is
 * still before `lateUntil` ("HH:MM" Bangkok, same day; default: 20 min after the target) — otherwise `{skip:true}` and the caller must not send.
 * A run more than `maxWaitMs` BEFORE the target is also skipped (off schedule). Returns what happened, for logging/tests. */
export async function waitUntilBangkokTime(hhmm, { now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxWaitMs = 50 * 60000, maxLateMs = 20 * 60000, lateUntil = null } = {}) {
  if (!hhmm) return { waited: 0, reason: 'no target' };
  const t0 = now();
  const ms = msUntilBangkokTime(hhmm, t0);
  if (ms === null) { console.log(`TARGET_TIME_BKK "${hhmm}" is not HH:MM — sending at once.`); return { waited: 0, reason: 'invalid' }; }
  if (ms === 0) {
    const [h, m] = String(hhmm).trim().split(':').map(Number);
    const lateMs = t0 - (bkkStartOfDay(t0) + h * 3600000 + m * 60000);
    const cut = lateUntil && /^([01]?\d|2[0-3]):([0-5]\d)$/.test(lateUntil) ? lateUntil.split(':').map(Number) : null;
    const allowed = cut ? t0 <= bkkStartOfDay(t0) + cut[0] * 3600000 + cut[1] * 60000 : lateMs <= maxLateMs;
    if (!allowed) { console.log(`Started ${Math.round(lateMs / 60000)} min after ${hhmm} (Bangkok)${cut ? ', past the ' + lateUntil + ' cut-off' : ''} — too late, NOT sending.`); return { waited: 0, reason: 'too late', skip: true }; }
    console.log(`Past ${hhmm} (Bangkok) by ${Math.round(lateMs / 60000)} min — sending at once.`);
    return { waited: 0, reason: 'late' };
  }
  if (ms > maxWaitMs) { console.log(`${hhmm} (Bangkok) is ${Math.round(ms / 60000)} min away — the run is off schedule, NOT sending.`); return { waited: 0, reason: 'too far', skip: true }; }
  console.log(`Waiting ${Math.round(ms / 1000)} s until ${hhmm} Bangkok time…`);
  await sleep(ms);
  return { waited: ms, reason: 'waited' };
}

/** True when this notifier already SENT today (Bangkok date) — so a GitHub-scheduled fallback run and an external (cron-job.org) trigger never
 * both post the same message. `round` (HOSxP round 1 vs 2) and `month` (monthly report) must match too when given. Reads meta/notifyStatus; never throws (false on error). */
export async function alreadySentToday(db, kind, { now = Date.now(), round = null, month = null } = {}) {
  try {
    const st = (await db.doc('meta/notifyStatus').get()).data()?.[kind];
    if (!st || st.result !== 'sent' || !Number.isFinite(st.ranAt)) return false;
    if (round != null && st.round !== round) return false;
    if (month != null && st.month !== month) return false; // the monthly report: a manual send of ANOTHER month must not suppress this month's scheduled one
    return bkkStartOfDay(st.ranAt) === bkkStartOfDay(now);
  } catch (e) { console.error('could not read notifyStatus:', e.message || e); return false; }
}

// ---- Run health stamps -------------------------------------------------------------------------------------------------------------
// Each scheduled notifier records that it RAN (and how it ended) in meta/notifyStatus.<kind> via the Admin SDK (bypasses rules; the app may
// read meta/*). The app warns an admin when a job has not run for days or its last run failed — otherwise a stopped scheduler, a revoked
// key or a disabled workflow is silent. "Ran" is stamped even when nothing needed sending (a clean day is a healthy run).
export async function stampRun(db, kind, result, extra = {}) {
  try {
    // mergeFields REPLACES this job's whole entry (a plain {merge:true} deep-merges maps, so an old `error` would linger after a good run) while
    // leaving the other jobs' entries untouched.
    await db.doc('meta/notifyStatus').set({ [kind]: { ranAt: Date.now(), result, ...extra } }, { mergeFields: [kind] });
  } catch (e) { console.error('could not stamp meta/notifyStatus.' + kind + ':', e.message || e); }
}

/** A scheduled run on a day off (the external trigger fires every day, holidays included; real case: the stock summary reached the group on Sat 26 Dec).
 * Nothing is sent; the job is stamped as having run, so four days off in a row do not read as "stopped" — unless its last run FAILED, which must stay visible. */
export async function skippedForDayOff(db, kind, { now = Date.now(), dryRun = false } = {}) {
  if (!process.env.TARGET_TIME_BKK || !isDayOff(now)) return false;
  console.log('Weekend or holiday — no scheduled message today.');
  if (dryRun) return true;
  let failed = false;
  try { failed = (await db.doc('meta/notifyStatus').get()).data()?.[kind]?.result === 'failed'; } catch (e) { console.error('could not read notifyStatus:', e.message || e); }
  if (!failed) await stampRun(db, kind, 'nothing', { why: 'day-off' });
  return true;
}
