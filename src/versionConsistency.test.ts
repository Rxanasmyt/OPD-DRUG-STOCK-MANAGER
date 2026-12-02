// The VERSION file is compiled into the app (?raw import: login/More screens, Sentry release, the "newer version available" comparison) and published by
// scripts/publish-app-version.mjs. It was once accidentally emptied by a version-bump script — this keeps VERSION, package.json, package-lock.json and the
// newest CHANGELOG heading in lock-step.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const version = readFileSync('VERSION', 'utf8').trim();
describe('version files', () => {
  it('VERSION is a non-empty semantic version', () => { expect(version).toMatch(/^\d+\.\d+\.\d+$/); });
  it('matches package.json', () => { expect((JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version).toBe(version); });
  it('matches package-lock.json (root and the root package entry)', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { version: string; packages: Record<string, { version: string }> };
    expect(lock.version).toBe(version);
    expect(lock.packages['']!.version).toBe(version);
  });
  it('is the newest entry in CHANGELOG.md', () => {
    const m = /^## \[(\d+\.\d+\.\d+)\]/m.exec(readFileSync('CHANGELOG.md', 'utf8'));
    expect(m?.[1]).toBe(version);
  });
});
