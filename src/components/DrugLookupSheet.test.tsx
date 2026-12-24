import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { DrugFinder } from './DrugFinder';
import DrugLookupSheet from './DrugLookupSheet';

const DAY = 86400000;
const MED = {
  id: 'm1', code: 'MED-0063', name: 'Atorvastatin 40 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 5000, parFloor: 1700, floorMin: 900, floor: 330, bin: 'I1', binSub: 'A2-3', packSize: 30, used30: 6000, usedPrev30: 5000, volatility: 1,
};
const OTHER = { ...MED, id: 'm2', code: 'MED-0064', name: 'Amlodipine 5 mg', bin: 'J5', floor: 2000, parFloor: 2500, floorMin: 1000 };
const INACTIVE = { ...MED, id: 'm3', code: 'MED-0065', name: 'Atenolol 50 mg', active: false };
const LOTS = [
  { id: 'l1', medId: 'm1', code: 'LOT-MED0063-AAAAAA', lotNo: 'B22', qty: 70, exp: Date.now() + 400 * DAY },
  { id: 'l2', medId: 'm1', code: 'LOT-MED0063-BBBBBB', lotNo: 'A11', qty: 50, exp: Date.now() + 20 * DAY },
];

async function setup(role = 'pharm') {
  renderWithApp(<><DrugFinder /><DrugLookupSheet /></>);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED, OTHER, INACTIVE]);
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  fireCollection('lots', LOTS);
}

describe('DrugFinder → DrugLookupSheet', () => {
  it('finds an active drug by name / code / shelf and shows both stock stages on the result row', async () => {
    await setup();
    const input = screen.getByPlaceholderText(/ค้นหายา/);
    fireEvent.change(input, { target: { value: 'atorva' } });
    const hit = await screen.findByTestId('finder-hit');
    expect(hit.textContent).toContain('Atorvastatin 40 mg');
    expect(hit.textContent).toContain('หน้างาน 330');
    expect(hit.textContent).toContain('substock 120');
    fireEvent.change(input, { target: { value: 'J5' } }); // shelf code
    expect((await screen.findByTestId('finder-hit')).textContent).toContain('Amlodipine');
    fireEvent.change(input, { target: { value: 'ate' } }); // matches the inactive Atenolol only → nothing offered, and it says why
    await waitFor(() => expect(screen.queryByTestId('finder-hit')).toBeNull());
    expect(screen.getByText(/ปิดใช้งานอยู่ในแอป/)).toBeTruthy();
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(await screen.findByText(/ไม่พบยาที่ตรงกับ/)).toBeTruthy();
  });
  it('opens the overview: snapshot of shelf + substock, lots soonest-expiry first with the warning, and shortcuts', async () => {
    await setup('admin');
    fireEvent.change(screen.getByPlaceholderText(/ค้นหายา/), { target: { value: 'MED-0063' } });
    fireEvent.click(await screen.findByTestId('finder-hit'));
    const sheet = await screen.findByTestId('drug-lookup');
    expect(sheet.querySelector('[data-testid=snap-floor]')!.textContent).toContain('330');
    expect(sheet.querySelector('[data-testid=snap-sub]')!.textContent).toContain('120');
    const lots = [...sheet.querySelectorAll('[data-testid=lookup-lot]')].map((e) => e.textContent!);
    expect(lots).toHaveLength(2);
    expect(lots[0]).toContain('A11'); // 20 days left → first
    expect(lots[0]).toContain('อีก 20 วัน');
    expect(lots[1]).toContain('B22');
    expect(sheet.textContent).toContain('บัตรคุมยา');
    expect(sheet.textContent).toContain('รับเข้า');
    expect(sheet.textContent).toContain('แก้ไขข้อมูลยา'); // admin only
  });
  it('a non-admin gets the same overview but no edit shortcut', async () => {
    await setup('tech');
    fireEvent.change(screen.getByPlaceholderText(/ค้นหายา/), { target: { value: 'MED-0063' } });
    fireEvent.click(await screen.findByTestId('finder-hit'));
    const sheet = await screen.findByTestId('drug-lookup');
    expect(sheet.textContent).not.toContain('แก้ไขข้อมูลยา');
    expect(sheet.textContent).toContain('นับสต็อก');
  });
});
