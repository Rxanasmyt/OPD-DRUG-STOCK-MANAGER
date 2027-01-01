import { describe, expect, it } from 'vitest';
import { differsBy, dropLeadingStrength, medForm, nameKey, nameParts, sameNames } from './sameName';
import type { Med } from '../types';

const m = (id: string, name: string, unit = 'เม็ด', extra: Partial<Med> = {}) => ({ id, code: 'C-' + id, name, unit, active: true, ...extra }) as unknown as Med;

describe('drugs that share a name', () => {
  it('finds the other strengths and forms, by id and by code, and leaves a drug with a name of its own alone', () => {
    const g = sameNames([m('1', 'DEMOSEMIDE 40 mg. เม็ด'), m('2', 'demosemide inj. 20 mg/2ml', 'Amp'), m('3', '500 mg. DEMOSEMIDE 500 mg. เม็ด'), m('4', 'OTHERIDE 5 mg เม็ด'), m('5', 'DEMOSEMIDE 10 mg เม็ด', 'เม็ด', { active: false })]);
    expect(g.get('1')!.others.map((x) => x.id)).toEqual(['2', '3']);
    expect(g.get('C-2')!.med.id).toBe('2');
    expect(g.has('4')).toBe(false);
    expect(g.has('5')).toBe(false); // not in use: it cannot be picked
  });

  it('does not take different drugs for one because of a general first word', () => {
    expect(nameKey('VITAMIN C 100 mg เม็ด')).not.toBe(nameKey('Vitamin B complex เม็ด'));
    expect(nameKey('Calcium carbonate 1 g')).not.toBe(nameKey('CALCIUM gluconate 10 % inj'));
    expect(nameKey('10 %')).toBe('');
  });

  it('reads the form from name and unit before the form field, which is often wrong', () => {
    expect(medForm(m('1', 'DEMOCREAM cream 1 %', 'หลอด', { dosageForm: 'CAPSULES' }))).toBe('top');
    expect(medForm(m('1', 'DEMO 1 g', 'Vial'))).toBe('inj');
    expect(medForm(m('1', 'DEMO 500 mg (VG)', 'เม็ด (VG)'))).toBe('supp');
    expect(medForm(m('1', 'DEMO EAR DROP 1 %', 'ขวด'))).toBe('ear');
    expect(medForm(m('1', 'DEMO syrup 120 mg/5ml', 'ขวด'))).toBe('liq');
    expect(medForm(m('1', 'DEMO 5', 'x', { dosageForm: 'TABLETS' }))).toBe('tab');
    expect(medForm(m('1', 'DEMO 5', 'x'))).toBe(''); // nothing says: no mark is better than a wrong one
  });

  it('takes a strength typed in front away only when the same one follows', () => {
    expect(dropLeadingStrength('10 mg. DEMOPINE 10 mg. เม็ด')).toBe('DEMOPINE 10 mg. เม็ด');
    expect(dropLeadingStrength('20 mg.DEMOPRIL 20 MG เม็ด')).toBe('DEMOPRIL 20 MG เม็ด');
    expect(dropLeadingStrength('10 mg DEMOPINE 100 mg เม็ด')).toBe('10 mg DEMOPINE 100 mg เม็ด');
    expect(dropLeadingStrength('5 mg DEMOPINE เม็ด')).toBe('5 mg DEMOPINE เม็ด');
    expect(dropLeadingStrength('2.5 mg DEMOPINE 2.5 mg เม็ด')).toBe('DEMOPINE 2.5 mg เม็ด');
    expect(dropLeadingStrength('2.5 mg DEMOPINE 25 mg เม็ด')).toBe('2.5 mg DEMOPINE 25 mg เม็ด');
    expect(dropLeadingStrength('5 mg DEMOPINE 2.5 mg เม็ด')).toBe('5 mg DEMOPINE 2.5 mg เม็ด');
    expect(nameParts(m('1', '10 mg. DEMOPINE 10 mg. เม็ด'))).toEqual({ name: 'DEMOPINE', strength: '10 mg.' });
  });

  it('names what else tells two apart: slow release, a second ingredient', () => {
    expect(differsBy(m('1', 'Demophine 10 mg. เม็ด'), m('2', 'Demophine SR 10 mg. เม็ด'))).toBe('SR');
    expect(differsBy(m('1', 'DEMOCAINE 2 %', 'Vial'), m('2', 'DEMOCAINE+DEMOLINE 2 %', 'Vial'))).toBe('+DEMOLINE');
    expect(differsBy(m('1', 'Demophine 10 mg. เม็ด'), m('2', 'DEMOPHINE - PL 20 mg. เม็ด'))).toBe('');
  });
});
