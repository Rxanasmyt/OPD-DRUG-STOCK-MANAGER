// CI/CD hardening guard (OWASP CI/CD / least privilege): workflows that only read the repo declare `permissions: contents: read`, and every job has a
// `timeout-minutes` so a hung Firestore/LINE script cannot hold a runner for the 6-hour default.
// Not covered on purpose: deploy-pages (needs contents: write), firestore-backup and deploy-firebase-hosting (push / deploy with their own tokens).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const READ_ONLY = ['ci', 'daily-metrics', 'dispensed-monthly', 'hosxp-reminder', 'intraday-metrics', 'low-stock-notify', 'monthly-returns-report', 'recompute-usage-stats', 'stock-drift-check', 'substock-zero-notify'];

describe('GitHub Actions workflow hardening', () => {
  for (const name of READ_ONLY) {
    const text = readFileSync('.github/workflows/' + name + '.yml', 'utf8');
    it(name + ': contents: read only', () => {
      expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text).not.toMatch(/contents: write|secrets\.GITHUB_TOKEN/);
    });
    it(name + ': every job has a timeout', () => {
      const jobs = (text.match(/^ {4}runs-on:/gm) ?? []).length;
      const timeouts = (text.match(/^ {4}timeout-minutes: \d+/gm) ?? []).length;
      expect(jobs).toBeGreaterThan(0);
      expect(timeouts).toBe(jobs);
    });
  }
});

// The repo is public: a drug name (or a person's name) in console output can be read by anyone. Names go through scripts/public-log.mjs instead.
describe('scripts run by a workflow never print names to the public log', () => {
  const flows = readdirSync('.github/workflows').map((f) => readFileSync('.github/workflows/' + f, 'utf8')).join('\n');
  const used = [...new Set([...flows.matchAll(/scripts\/([\w.-]+\.mjs)/g)].map((m) => m[1]))];
  it.each(used)('%s', (f) => {
    const bad = readFileSync('scripts/' + f, 'utf8').split('\n').filter((l) => /console\.(log|warn|error)\(/.test(l) && /\b(r|m|med|t|x|u)\.(name|medName|by|hn)\b|JSON\.stringify\(metrics|\+ text\b/.test(l));
    expect(bad).toEqual([]);
  });
});
