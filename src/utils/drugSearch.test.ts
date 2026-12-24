import { describe, it, expect } from 'vitest';
import { drugSearch, findDrugs } from './drugSearch';

const M = (name: string, code: string, extra = {}) => ({ name, code, ...extra });
const meds = [
  M('10 mg. AMLODIPINE besylate TAB', 'MED-0001', { bin: 'C4-6' }), M('AMLODIPINE 5 mg เม็ด', 'MED-0002'), M('SIMVASTATIN 20 mg เม็ด', 'MED-0025'),
  M('PARACETAMOL 500mg', 'MED-0035', { whCode: '1100457' }), M('PARACETAMOL syrup 120 mg/5 ml', 'MED-0036'), M('Vitamin B12 inj 1,000 mcg', 'MED-0040'), M('น้ำเกลือล้างแผล', 'MED-0050'),
];
const names = (q: string) => findDrugs(meds, q, 10).map((m) => m.code);

describe('drugSearch', () => {
  it('finds words in any order, whatever stands between them', () => {
    expect(names('amlodipine 10')).toEqual(['MED-0001']);
    expect(names('10 amlo')).toEqual(['MED-0001']);
    expect(names('para 500 mg')).toEqual(['MED-0035']);
    expect(names('vitamin b12 1000')).toEqual(['MED-0040']);
  });
  it('a strength starts at the start of a number: 5 mg is not 25 or 0035', () => {
    expect(names('amlodipine 5')).toEqual(['MED-0002']);
    expect(names('paracetamol 5')[0]).toBe('MED-0036'); // exactly 5 before 500
  });
  it('still finds part of a word, a code, a shelf, a warehouse code and Thai', () => {
    expect(names('statin')).toEqual(['MED-0025']);
    expect(names('0035')).toEqual(['MED-0035']);
    expect(names('c4-6')).toEqual(['MED-0001']);
    expect(names('100457')).toEqual(['MED-0035']);
    expect(names('ล้างแผล')).toEqual(['MED-0050']);
  });
  it('forgives a misspelling only when nothing matches as typed', () => {
    expect(names('paracetamal 500')).toEqual(['MED-0035']);
    expect(names('simvastin')).toEqual(['MED-0025']);
    expect(drugSearch(meds, 'simvastatin').fuzzy).toBe(false);
    expect(drugSearch(meds, 'amoldipine').fuzzy).toBe(true); // swapped letters
    expect(names('amoldipine')).toHaveLength(2);
    expect(names('ibuprofen')).toEqual([]);
    expect(names('paracetamal 650')).toEqual([]); // the strength is never guessed
  });
  it('an empty box matches everything and picks nothing', () => {
    expect(meds.every(drugSearch(meds, '  ').has)).toBe(true);
    expect(names(' ')).toEqual([]);
  });
});
