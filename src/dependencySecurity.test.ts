// Supply-chain guard: advisories GHSA-gg6h-894w-4m9c (re2js < 2.8.7, quadratic-time ReDoS; bundled into the browser build through firebase/firestore) and
// the @grpc/grpc-js < 1.13.6 advisories (used by the Node scripts / firebase-admin). Pinned through package.json `overrides`; this fails if the lockfile
// ever resolves an older copy again (e.g. after a careless `npm install` that drops the override).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version?: string }> };
const versionsOf = (name: string) => Object.entries(lock.packages).filter(([k]) => k === 'node_modules/' + name || k.endsWith('/node_modules/' + name)).map(([, v]) => v.version ?? '');
const gte = (v: string, min: string) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); } return true; };

describe('pinned-safe transitive dependencies', () => {
  it('re2js ≥ 2.8.7 everywhere in the lockfile', () => {
    const vs = versionsOf('re2js'); expect(vs.length).toBeGreaterThan(0);
    for (const v of vs) expect(gte(v, '2.8.7'), 're2js ' + v).toBe(true);
  });
  it('@grpc/grpc-js ≥ 1.13.6 everywhere in the lockfile', () => {
    const vs = versionsOf('@grpc/grpc-js'); expect(vs.length).toBeGreaterThan(0);
    for (const v of vs) expect(gte(v, '1.13.6'), 'grpc-js ' + v).toBe(true);
  });
});
