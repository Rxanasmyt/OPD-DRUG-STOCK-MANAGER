// Safety net on the REAL formulary (src/data/med_list.csv, 500+ drugs): reformatting a drug's name
// (periods, case, spacing, word order) must never resolve to a DIFFERENT drug, and every name must
// still resolve to itself.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { matchHosxpMed, diagnoseMiss, inactiveMatchesFor } from './selectors';
import type { Med } from '../types';

describe('matchHosxpMed on the real formulary', () => {
  const names = fs.readFileSync('src/data/med_list.csv', 'utf8').split(/\r?\n/).slice(1).filter(Boolean)
    .map((l) => l.match(/^(\d+),(.*?),([^,]*),([^,]*),([\d.]+)$/)?.[2]).filter((x): x is string => !!x);
  const meds = names.map((n, i) => ({ id: String(i), name: n, active: true, hosxpAliases: [] })) as unknown as Med[];

  it('loads a realistic formulary', () => { expect(meds.length).toBeGreaterThan(400); });
  it('every drug name resolves exactly to itself', () => {
    const bad = meds.filter((m) => { const r = matchHosxpMed(meds, m.name); return r.kind !== 'exact' || r.medId !== m.id; }).map((m) => m.name);
    expect(bad).toEqual([]);
  });
  it('reformatted names never resolve to a different drug', () => {
    const wrong: string[] = [];
    for (const m of meds) {
      const variants = [m.name.replace(/\./g, ''), m.name.toUpperCase(), m.name.split(/\s+/).reverse().join(' ')];
      for (const v of variants) {
        const r = matchHosxpMed(meds, v);
        if (r.kind === 'exact' && r.medId !== m.id) wrong.push(m.name + ' | ' + v);
      }
    }
    expect(wrong).toEqual([]);
  });

  // Real report: the HOSxP attach screen froze. Matching a 250-row file and diagnosing 60 missing drugs
  // against the unmatched names took ~30 s (re-normalising every med name for every call).
  it('matching a big file and diagnosing misses stays fast (screen must not freeze)', () => {
    const rows = names.slice(0, 250).map((n, i) => (i % 2 ? 'ZZ ' + n.split(' ').reverse().join(' ') : n.replace(/\./g, '')));
    const t0 = performance.now();
    const matches = rows.map((r) => matchHosxpMed(meds, r));
    const unmatched = rows.filter((_, i) => matches[i].kind === 'none');
    for (const m of meds.slice(0, 60)) diagnoseMiss(m, unmatched, meds);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('HOSxP "(HAD) " high-alert prefix (seen on the real 20-11-69 export)', () => {
  const med = (id: string, name: string) => ({ id, name, active: true, hosxpAliases: [] }) as unknown as Med;
  it('matches the app name that kept no prefix EXACTLY (no "ไม่ตรงชื่อเป๊ะ" confirm)', () => {
    const meds = [med('a', 'ADRENaline - PL 1 mg./ml. Amphule (1 mL)'), med('w', 'Warfarin (สีส้ม) 2 mg. เม็ด')];
    expect(matchHosxpMed(meds, '(HAD) ADREnaline - PL 1 mg./ml. Amphule (1 ml.)')).toEqual({ kind: 'exact', medId: 'a' });
    expect(matchHosxpMed(meds, '(HAD) Warfarin (สีส้ม) 2 mg. เม็ด')).toEqual({ kind: 'exact', medId: 'w' });
  });
  it('still never merges different strengths or different drugs', () => {
    const meds = [med('a', 'MORPHINE 10 mg/ml Amphule'), med('b', 'MORPHINE 30 mg/ml Amphule')];
    expect(matchHosxpMed(meds, '(HAD) MORPHINE 10 mg/ml Amphule')).toEqual({ kind: 'exact', medId: 'a' });
    expect(matchHosxpMed(meds, '(HAD) MORPHINE 50 mg/ml Amphule').kind).not.toBe('exact');
  });
  it('a name that is only the prefix does not match everything', () => {
    expect(matchHosxpMed([med('a', 'X 5 mg')], '(HAD)').kind).toBe('none');
  });
});

describe('inactive meds (closed in the app but still in the hospital)', () => {
  const med = (id: string, name: string, active: boolean, aliases: string[] = []) => ({ id, name, active, hosxpAliases: aliases }) as unknown as Med;
  it('matchHosxpMed never resolves to an inactive med (so it can never be deducted)', () => {
    expect(matchHosxpMed([med('a', 'MORPHINE 10 mg/ml Amphule', false)], '(HAD) MORPHINE 10 mg/ml Amphule').kind).toBe('none');
  });
  it('inactiveMatchesFor says "it exists but is off" — by name, spelling variant, or alias; never fuzzy', () => {
    const meds = [med('a', 'MORPHINE 10 mg/ml Amphule', false), med('b', 'Oseltamivir susp', false, ['Oseltamivir - เฉพาะราย 10 mg./ml. ซีซี']), med('c', 'MORPHINE 30 mg/ml Amphule', true)];
    expect(inactiveMatchesFor(meds, '(HAD) MORPHINE 10 mg./ml. Amphule').map((m) => m.id)).toEqual(['a']);
    expect(inactiveMatchesFor(meds, 'Oseltamivir - เฉพาะราย 10 mg./ml. ซีซี').map((m) => m.id)).toEqual(['b']);
    expect(inactiveMatchesFor(meds, 'MORPHINE 30 mg/ml Amphule')).toEqual([]); // that one is ACTIVE
    expect(inactiveMatchesFor(meds, 'MORPHINE 50 mg/ml Amphule')).toEqual([]);
  });
  it('also recognises a switched-off med whose app name is a shorter spelling of the file name (e.g. IV fluids)', () => {
    const meds = [med('n', 'NSS 0.9 % ขวด', false), med('d', 'D-5-N/2 (5+0.45) %', false), med('x', 'Amoxicillin 250 mg', false)];
    expect(inactiveMatchesFor(meds, 'NSS 0.9 % ขวด (1,000 ml.)').map((m) => m.id)).toEqual(['n']);
    expect(inactiveMatchesFor(meds, 'Amoxicillin 500 mg แคปซูล')).toEqual([]); // different strength: still needs a human
  });
});

describe("the drug's own unit behind its name (HOSxP exports the unit in its own column)", () => {
  const med = (id: string, name: string, unit: string) => ({ id, name, unit, active: true }) as unknown as Med;
  const meds = [med('t', 'Alphacillin + Betabactam (Brandix) 4.5 g.', 'Vial'), med('c', 'Creamix+Salix 0.1+3.0 % หลอด (5 g.)', 'หลอด (5 g.)'), med('c1', 'Creamix 0.1 % หลอด (5 g.)', 'หลอด (5 g.)')];
  it('is an exact match, also for combination products', () => {
    expect(matchHosxpMed(meds, 'Alphacillin + Betabactam (Brandix) 4.5 g. Vial')).toEqual({ kind: 'exact', medId: 't' });
    expect(matchHosxpMed(meds, 'Creamix+Salix 0.1+3.0 % หลอด (5 g.) หลอด (5 g.)')).toEqual({ kind: 'exact', medId: 'c' });
  });
  it('another unit or another strength is still asked about', () => {
    expect(matchHosxpMed(meds, 'Alphacillin + Betabactam (Brandix) 4.5 g. ขวด').kind).not.toBe('exact');
    expect(matchHosxpMed(meds, 'Alphacillin + Betabactam (Brandix) 2.25 g. Vial').kind).not.toBe('exact');
  });
  it('two records that read the same are never picked between', () => {
    expect(matchHosxpMed([med('a', 'Deltamin+Epsin 1+2 mg', 'เม็ด'), med('b', 'Deltamin+Epsin 1+2 mg เม็ด', 'เม็ด')], 'Deltamin+Epsin 1+2 mg เม็ด เม็ด')).toEqual({ kind: 'exact', medId: 'b' });
    expect(matchHosxpMed([med('a', 'Deltamin+Epsin 1+2 mg', 'เม็ด'), med('b', 'Deltamin+Epsin 1+2 mg', 'เม็ด')], 'Deltamin+Epsin 1+2 mg เม็ด').kind).not.toBe('exact');
  });
});
