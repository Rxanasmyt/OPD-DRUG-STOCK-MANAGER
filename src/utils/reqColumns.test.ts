// Name, strength and unit for the requisition's three columns, from the one string the app keeps.
import { describe, it, expect } from 'vitest';
import { reqNameParts, reqUnit } from './reqColumns';

const cut = (n: string, u: string) => { const r = reqNameParts(n, u); return [r.name, r.strength]; };
describe('reqNameParts', () => {
  it.each([
    ['CAPTOPRIL 25 mg. เม็ด', 'เม็ด', 'CAPTOPRIL', '25 mg.'],
    ['Furosemide tab (Lasix) - PL 40 mg. เม็ด', 'เม็ด', 'Furosemide tab (Lasix) - PL', '40 mg.'],
    ['10 mg. AMLODIPINE 10 mg. เม็ด', 'เม็ด', '10 mg. AMLODIPINE', '10 mg.'],
    ['Clonazepam 2 mg 2 mg. เม็ด', 'เม็ด', 'Clonazepam', '2 mg.'],
    ['Triferdine 0.15+60.81+0.4 เม็ด', 'เม็ด', 'Triferdine', '0.15+60.81+0.4'],
    ['Augmentin susp.- 400+57 mg. ขวด', 'ขวด', 'Augmentin susp.-', '400+57 mg.'],
    ['CPM Syrup 2 mg./5ml. ขวด (60 ml.)', 'ขวด (60 ml.)', 'CPM Syrup', '2 mg./5ml.'],
    ['E.KCl ( ..60.....ซีซี) 20 mEq/15ml ขวด (60ซีซี)', 'ขวด (60ซีซี)', 'E.KCl ( ..60.....ซีซี)', '20 mEq/15ml'],
    ['vitamin A 25,000 u - vit A - PL 25,000 u. เม็ด', 'เม็ด', 'vitamin A 25,000 u - vit A - PL', '25,000 u.'],
    ['TRIAMCINOLONE(5g) Cr. 0.02 % หลอด (5 g.)', 'หลอด (5 g.)', 'TRIAMCINOLONE(5g) Cr.', '0.02 %'],
    ['WARFARIN (สีฟ้า) 3 mg. เม็ด', 'เม็ด', 'WARFARIN (สีฟ้า)', '3 mg.'],
    ['ฟ้าทะลายโจร 500 mg. แค็บซูล', 'แค็บซูล', 'ฟ้าทะลายโจร', '500 mg.'],
    ['UNISON ENEMA  20 ml . ขวด (20 ml.)', 'ขวด (20 ml.)', 'UNISON ENEMA', '20 ml'],
    ['Bemiparin 5,000 IU', 'Syringe', 'Bemiparin', '5,000 IU'],
    ['ยาแคปซูลประสะไพล - แค็บซูล', 'แค็บซูล', 'ยาแคปซูลประสะไพล', ''], // no strength: nothing is made up
    ['vitamin B complex - PL mg. เม็ด', 'เม็ด', 'vitamin B complex - PL', ''],
  ])('%s', (n, u, name, strength) => { expect(cut(n, u)).toEqual([name, strength]); });
});
it('reqUnit: one spelling per form, the size kept', () => {
  expect(['เม็ด', 'tab', 'tablet', 'แค็บซูล', 'capsule', 'Amphule (1 ml.)', 'Amp.(2ml)', 'amp', 'Vial (10 ml.)', 'หลอด(60 dose)', '1 ขวด ( 60 ml. )', '30 dose/กล่อง', 'ขวด'].map(reqUnit))
    .toEqual(['เม็ด', 'เม็ด', 'เม็ด', 'แคปซูล', 'แคปซูล', 'Amp (1 ml.)', 'Amp (2ml)', 'Amp', 'Vial (10 ml.)', 'หลอด (60 dose)', 'ขวด (60 ml.)', 'กล่อง (30 dose)', 'ขวด']);
});
