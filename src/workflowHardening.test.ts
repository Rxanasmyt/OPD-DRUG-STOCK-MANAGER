// CI/CD hardening guard (OWASP CI/CD / least privilege): workflows that only read the repo declare `permissions: contents: read`, and every job has a
// `timeout-minutes` so a hung Firestore/LINE script cannot hold a runner for the 6-hour default.
// Not covered on purpose: deploy-pages (needs contents: write), firestore-backup and deploy-firebase-hosting (push / deploy with their own tokens).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const READ_ONLY = ['ci', 'daily-metrics', 'diagnose-reconcile-failure', 'dispensed-monthly', 'hosxp-reminder', 'intraday-metrics', 'low-stock-notify', 'monthly-returns-report', 'recompute-usage-stats', 'stock-drift-check', 'substock-zero-notify'];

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
