// Enter/Space inside a tappable drug row belongs to the control it was pressed in — it used to open the stock card (เติมหน้างาน, รับเข้า, หน้าหลัก).
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TransferScreen from './TransferScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, floorMin: 50, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const Where = () => <i data-testid="screen">{useApp().state.screen}</i>;

describe('keyboard inside a refill row', () => {
  it('Enter in the quantity box and on “+” stay on the list; Enter on the name opens the card', async () => {
    const user = userEvent.setup();
    renderWithApp(<><TransferScreen /><Where /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 't' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]); fireCollection('lots', [{ id: 'l1', medId: 'm1', lotNo: 'L', qty: 400, exp: Date.now() + 9e9 }]);
    const box = await screen.findByLabelText('จำนวน ' + MED.name) as HTMLInputElement;
    const before = screen.getByTestId('screen').textContent;
    await user.type(box, '20{Enter}');
    expect(screen.getByTestId('screen').textContent).toBe(before);
    expect(box.value).toBe('20');
    screen.getByLabelText('เพิ่มจำนวน ' + MED.name).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('screen').textContent).toBe(before);
    expect(Number(box.value)).toBeGreaterThan(20);
    screen.getByRole('button', { name: MED.name }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('screen').textContent).toBe('substockcard');
  });
});
