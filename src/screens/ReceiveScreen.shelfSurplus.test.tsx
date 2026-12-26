import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const base = { code: 'MED-0001', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 130, parFloor: 90, floorMin: 45, bin: 'A1', used30: 90, usedPrev30: 0, volatility: 0, reqCategory: 'tab' };

describe('Receive — shelf surplus counts as supply', () => {
  it('a drug with an empty substock but a heavy shelf is not on the "ควรเบิกจากคลังใหญ่" list; a really empty one is', async () => {
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...base, id: 'h', name: 'Heavy shelf drug', floor: 560 }, { ...base, id: 'e', name: 'Truly empty drug', floor: 40 }]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('lots', []); fireCollection('pendingReceives', []);
    await screen.findByText(/Truly empty drug/);
    expect(screen.queryByText(/Heavy shelf drug/)).not.toBeInTheDocument();
  });
});
