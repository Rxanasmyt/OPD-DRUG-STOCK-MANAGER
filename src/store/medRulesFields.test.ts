import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The database refuses a whole write when it holds one field that firestore.rules does not list. Renaming a drug sent `prevNames`, which was not listed: every rename
 * failed with "permission denied" while the tests here (which mock the database) stayed green. So what the edit form writes is compared with the rules themselves. */
const app = readFileSync('src/store/AppContext.tsx', 'utf8'), rules = readFileSync('firestore.rules', 'utf8');
const between = (s: string, from: string, to: string) => { const i = s.indexOf(from); expect(i).toBeGreaterThan(-1); return s.slice(i, s.indexOf(to, i)); };

describe('fields the drug form writes', () => {
  it('are all allowed for an admin by firestore.rules', () => {
    const save = app.slice(app.indexOf('const updateMedFull = '));
    const patch = between(save, 'const patch = {', '\n    };').replace(/\/\/.*$/gm, '');
    const written = [...new Set([...patch.matchAll(/(?:[{,]|^)\s*(\w+)(?=\s*[:,])/gm)].map((m) => m[1]!))];
    expect(written).toEqual(expect.arrayContaining(['name', 'unit', 'bin', 'reqCategory', 'prevNames']));
    const allowed = new Set([...between(rules.slice(rules.indexOf('match /meds/')), 'allow update: if (isAdmin()', '])').matchAll(/'(\w+)'/g)].map((m) => m[1]!));
    expect(written.filter((f) => !allowed.has(f))).toEqual([]);
  });
});
