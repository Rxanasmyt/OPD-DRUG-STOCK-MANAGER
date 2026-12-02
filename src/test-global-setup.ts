// Runs once before the test workers start. The app is used in Asia/Bangkok and CI runs in UTC — both hide code that accidentally depends on the MACHINE's
// timezone (e.g. new Date('2026-01-08T09:00:00') or getHours()). Pinning the suite to a zone that is neither makes such a dependency fail loudly here instead
// of silently shifting a "day" in production for someone whose device clock is set differently.
export default function setup() {
  process.env.TZ = 'America/Los_Angeles';
}
