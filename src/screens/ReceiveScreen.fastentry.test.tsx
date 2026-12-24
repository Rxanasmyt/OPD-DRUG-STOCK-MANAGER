// Fast receiving: the sheet's quantity field takes the cursor at once, Enter in it adds the line, and the search box gets the cursor back
// so the next drug of the delivery can be typed without any extra tap.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReceiveScreen from './ReceiveScreen';
import ReceiveConfirmSheet from '../components/ReceiveConfirmSheet';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
};
function Probe() { const { state } = useApp(); return <div data-testid="probe">{state.recvItems.length}:{state.recvMed ?? ''}</div>; }

describe('Receive — fast entry', () => {
  it('focuses the quantity, Enter adds the line, and the search box gets the cursor back', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ReceiveScreen /><ReceiveConfirmSheet /><Probe /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]); fireCollection('lots', []); fireCollection('pendingReceives', []);

    const search = await screen.findByPlaceholderText('ค้นหา / สแกนชื่อยา');
    await user.type(search, 'Amox{Enter}'); // exactly one match → Enter picks it
    const qty = await screen.findByRole('textbox', { name: 'จำนวน (เม็ด)' });
    await waitFor(() => expect(document.activeElement).toBe(qty));
    await user.keyboard('300{Enter}');
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('1:'));
    expect(document.querySelector('.recv-list--needs')).toBeNull(); // folded, so the receipt and its button stay close
    expect(screen.getByTestId('needs-unfold')).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('ค้นหา / สแกนชื่อยา')));
  });
});
