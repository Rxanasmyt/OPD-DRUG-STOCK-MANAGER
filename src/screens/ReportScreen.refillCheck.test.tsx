import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import ReportScreen from './ReportScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 2, had: false, active: true, parSub: 100, parFloor: 100, floor: 40, bin: 'A' + id, used30: 10, usedPrev30: 0, volatility: 0 });
describe('รายงานเบิกเข้าชั้น เทียบ จ่ายจริง', () => {
  it('opens on the drugs whose refill was not recorded, and the other groups are one tap away', async () => {
    const ts = Date.now() - 1000;
    seedCollection('txs', [
      { id: '1', type: 'reconcile_hosxp', medId: '1', name: 'Forgot', qty: -10, reportedQty: 90, coveredFrom: '2026-12-01', coveredTo: '2026-12-01', unit: 'เม็ด', by: 'x', ts },
      { id: '2', type: 'reconcile_hosxp', medId: '2', name: 'Shelfy', qty: -30, reportedQty: 30, coveredFrom: '2026-12-01', coveredTo: '2026-12-01', unit: 'เม็ด', by: 'x', ts },
    ] as never);
    renderWithApp(<ReportScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [med('1', 'Forgot 5 mg'), med('2', 'Shelfy 5 mg')]); fireCollection('lots', []);
    fireEvent.click(screen.getByRole('button', { name: '⚖️ เบิกเข้าชั้น เทียบ จ่ายจริง' }));
    const row = await screen.findByTestId('rc-row');
    expect(row).toHaveTextContent('Forgot 5 mg');
    expect(row).toHaveTextContent('จ่าย 90');
    expect(row).toHaveTextContent('ไม่มีบันทึก ~80 เม็ด · substock ในแอปเป็น 0');
    fireEvent.click(screen.getByRole('button', { name: 'ใช้ของเดิมบนชั้น (1)' }));
    await waitFor(() => expect(screen.getByTestId('rc-row')).toHaveTextContent('Shelfy 5 mg'));
  });
});
