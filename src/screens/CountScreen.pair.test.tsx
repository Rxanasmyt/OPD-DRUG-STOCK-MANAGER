import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import CountScreen from './CountScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string, extra = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floorMin: 50, floor: 90, bin: 'C7', used30: 0, usedPrev30: 0, volatility: 0, ...extra });

describe('นับคู่: shelf counted over → substock next', () => {
  it('offers the substock count, opens it on just those drugs, and says so when done', async () => {
    renderWithApp(<CountScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const ts = Date.now() - 60000;
    fireCollection('meds', [med('1', 'AAA 5 mg', { lastCountTs: ts }), med('2', 'BBB 5 mg')]);
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('lots', [{ id: 'l1', medId: '1', qty: 400, lotNo: 'X' }, { id: 'l2', medId: '2', qty: 400, lotNo: 'Y' }]);
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    fireCollection('txs', [{ id: 'c1', type: 'count', medId: '1', name: 'AAA 5 mg', qty: 60, unit: 'เม็ด', by: 'x', ts, loc: 'floor' }]);
    expect(await screen.findByTestId('pair-banner')).toHaveTextContent('AAA 5 mg (~60 เม็ด)');
    fireEvent.click(screen.getByRole('button', { name: 'นับ substock ต่อ' }));
    expect(await screen.findByText(/substock น่าจะเหลือราว 340 เม็ด/)).toBeInTheDocument();
    expect(screen.queryAllByText(/BBB/)).toHaveLength(0);
    fireCollection('meds', [med('1', 'AAA 5 mg', { lastCountTs: ts, lastSubCountTs: Date.now() }), med('2', 'BBB 5 mg')]);
    expect(await screen.findByText('นับคู่ครบแล้ว')).toBeInTheDocument();
  });
  it('asks for a substock the app has at 0 too, without inventing a figure', async () => {
    renderWithApp(<CountScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    const ts = Date.now() - 60000;
    fireCollection('meds', [med('1', 'AAA 5 mg', { lastCountTs: ts })]); fireCollection('lots', []);
    fireCollection('txs', [{ id: 'c1', type: 'count', medId: '1', name: 'AAA 5 mg', qty: 60, unit: 'เม็ด', by: 'x', ts, loc: 'floor' }]);
    const banner = await screen.findByTestId('pair-banner');
    expect(banner).toHaveTextContent('AAA 5 mg (แอปว่าหมด)'); expect(banner).not.toHaveTextContent('หยิบมา');
    fireEvent.click(screen.getByRole('button', { name: 'นับ substock ต่อ' }));
    expect(await screen.findByText(/แอปว่า substock หมด อาจยังมีของที่ไม่ได้ลงรับ/)).toBeInTheDocument();
  });
});
