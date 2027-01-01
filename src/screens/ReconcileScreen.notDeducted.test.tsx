// "Usually dispensed but not deducted from the file of …": never from a file the live list (newest 300 rows) only holds a part of.
import { describe, it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import ReconcileScreen from './ReconcileScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { dayStartOf } from '../utils/liveWindow';

const med = (id: string, name: string) => ({ id, code: id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 500, bin: 'A1', used30: 600, usedPrev30: 600, dispenseDays30: 20, volatility: 0 });
const Y = dayStartOf(Date.now()) - 86400000;
const iso = new Date(Y - 86400000 + 7 * 3600000).toISOString().slice(0, 10);
const cut = (medId: string, min: number) => ({ id: 'cut-' + medId, type: 'reconcile_hosxp', medId, name: medId, qty: -5, reportedQty: 5, unit: 'เม็ด', by: 'x', ts: Y + 3600000 + min * 1000, coveredFrom: iso, coveredTo: iso });
const counts = Array.from({ length: 299 }, (_, i) => ({ id: 'c' + i, type: 'count', loc: 'substock', medId: 'other', name: 'x', qty: 0, unit: 'เม็ด', by: 'x', ts: Y + 7200000 + (299 - i) * 1000 }));

describe('drugs the latest file did not deduct', () => {
  it('reads the rest of a day that was pushed out of the live list before naming anyone', async () => {
    renderWithApp(<ReconcileScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    seedCollection('txs', [...counts, cut('m2', 2), cut('m1', 1)]);
    act(() => { fireCollection('meds', [med('m1', 'ยาหนึ่ง'), med('m2', 'ยาสอง'), med('m3', 'ยาสาม')]); fireCollection('txs', [...counts, cut('m2', 2)]); });
    const head = await screen.findByText(/ยังไม่ถูกตัดยอดจากไฟล์วันที่/);
    expect(head).toHaveTextContent('(1 รายการ)');
    expect(head.parentElement).toHaveTextContent('ยาสาม'); expect(head.parentElement).not.toHaveTextContent('ยาหนึ่ง');
  });
});
