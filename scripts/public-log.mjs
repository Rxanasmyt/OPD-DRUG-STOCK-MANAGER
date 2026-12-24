// This repo is PUBLIC, so everything a workflow prints can be read by anyone. Drug names with stock figures, and staff names, must never reach an Actions log.
/** True inside GitHub Actions. Run on your own machine, the scripts still print everything. */
export const inPublicLog = (env = process.env) => env.GITHUB_ACTIONS === 'true';
/** Print `detail` only on a private machine; in Actions print `summary` (counts only). */
export function logPrivate(detail, summary, env = process.env) {
  console.log(inPublicLog(env) ? summary : detail);
}
