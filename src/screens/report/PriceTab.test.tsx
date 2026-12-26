// ราคายาและบริษัท: what the warehouse charged, delivery by delivery.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PriceTab } from './PriceTab';
import { renderWithApp } from '../../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../../test-utils/firebaseTestDouble';

const med = (id: string, name: string) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 9, had: false, active: true, parSub: 10, parFloor: 10, floor: 5, bin: 'A' + id, used30: 0, usedPrev30: 0, volatility: 0, noSubstock: false });
const pt = (t: string, d: string, no: string, p: number, c: string, o = {}) => ({ t, d, no, p, k: 100, q: 200, c, ...o });

describe('รายงานราคายาและบริษัท', () => {
  it('shows the last price against the one before, filters by movement and maker, and opens every delivery', async () => {
    seedCollection('medPrices', [
      { id: '1', name: 'Uptozole 5 mg', unit: 'เม็ด', points: [pt('a', '2026-11-02', '1', 100, 'ADV'), pt('b', '2026-12-25', '2', 125, 'BER001', { lot: 'L7', e: '2028-05-25' })] },
      { id: '2', name: 'Downpril 10 mg', unit: 'เม็ด', points: [pt('c', '2026-11-02', '1', 50, 'ADV'), pt('d', '2026-12-25', '2', 40, 'ADV')] },
      { id: '3', name: 'Oncedine 2 mg', unit: 'เม็ด', points: [pt('e', '2026-12-25', '2', 30, 'ADV')] },
    ]);
    renderWithApp(<PriceTab />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [med('1', 'Uptozole 5 mg'), med('2', 'Downpril 10 mg'), med('3', 'Oncedine 2 mg')]);
    const rows = await screen.findAllByTestId('price-row');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringMatching(/Uptozole.*BER001.*1\.25▲ 25%/), expect.stringMatching(/Downpril.*0\.40▼ 20%/), expect.stringMatching(/Oncedine.*0\.30ครั้งแรก/)]);
    fireEvent.click(screen.getByRole('button', { name: /ราคาลง \(1\)/ }));
    expect(screen.getAllByTestId('price-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^ทั้งหมด/ }));
    fireEvent.change(screen.getByLabelText('บริษัท'), { target: { value: 'BER001' } });
    expect(screen.getAllByTestId('price-row')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('price-row'));
    const h = within(screen.getByTestId('price-history'));
    expect(h.getByText('1.25 บาท/เม็ด')).toBeInTheDocument(); expect(h.getByText('1.00 บาท/เม็ด')).toBeInTheDocument();
    expect(h.getByText(/lot L7 · หมดอายุ 25 พ.ค. 71/)).toBeInTheDocument();
  });
});
