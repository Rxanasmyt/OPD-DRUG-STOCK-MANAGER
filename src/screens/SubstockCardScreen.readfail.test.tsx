// Out of reach of the server the SDK answers a query from this device's own copy, usually with nothing. The card used to say "ยานี้ยังไม่มีประวัติ substock" then.
import { it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getDocs } from 'firebase/firestore';
import SubstockCardScreen from './SubstockCardScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Testazole 500 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 50, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, dispenseDays30: 0, lastCountTs: null };

it('says that the history could not be loaded, and stays there until a new try brings it', async () => {
  const user = userEvent.setup();
  renderWithApp(<SubstockCardScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]); fireCollection('lots', [{ id: 'l1', medId: 'm1', qty: 770, lotNo: 'A1', exp: Date.now() + 4e10 }]);
  seedCollection('txs', [{ id: 't1', type: 'receive_from_central', name: MED.name, medId: 'm1', qty: 770, unit: 'เม็ด', to: 'substock', note: 'ใบเบิก REQ-1', by: 'x', ts: Date.now() - 86400000 }]);
  const real = vi.mocked(getDocs).getMockImplementation()!;
  vi.mocked(getDocs).mockImplementation((async () => ({ docs: [], metadata: { fromCache: true } })) as unknown as typeof getDocs);
  await user.type(screen.getByPlaceholderText('ค้นหาชื่อยา'), 'Testazole');
  await user.click(await screen.findByText(MED.name));
  expect(await screen.findByTestId('ledger-failed')).toHaveTextContent('โหลดประวัติรับ-จ่ายไม่สำเร็จ');
  expect(screen.queryByText(/ยังไม่มีประวัติ/)).toBeNull();
  vi.mocked(getDocs).mockImplementation(real);
  await user.click(screen.getByRole('button', { name: 'ลองใหม่' }));
  await waitFor(() => expect(screen.queryByTestId('ledger-failed')).toBeNull());
  expect((await screen.findAllByText(/REQ-1/)).length).toBeGreaterThan(0);
});
