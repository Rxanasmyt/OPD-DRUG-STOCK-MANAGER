// Seen on the "เติมหน้างานสำเร็จ" screen: substock 1,000, and right under it the last movement said "เหลือ 1,300". The history had arrived before the new balance.
import { it, expect } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { MedMiniCard } from './MedMiniCard';
import { renderWithApp } from '../test-utils/renderWithApp';
import { useApp } from '../store/AppContext';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';

const MED = { id: 'm1', code: 'MED-0001', name: 'Testazole 500 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1500, parFloor: 400, floor: 300, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0, dispenseDays30: 0, lastCountTs: null };
const When = () => (useApp().state.meds.length ? <MedMiniCard medId={asMedId('m1')} unit="เม็ด" /> : null);

it('the last movement ends at the balance of now, also when that arrives later than the history', async () => {
  const lot = (qty: number) => [{ id: 'l1', medId: 'm1', qty, lotNo: 'A', loc: 'x' }];
  seedCollection('txs', [{ id: 't1', type: 'transfer_to_floor', name: MED.name, medId: 'm1', qty: 300, unit: 'เม็ด', from: 'substock', to: 'floor', note: '', by: 'x', ts: Date.now() - 500 }]);
  renderWithApp(<When />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  act(() => { fireCollection('lots', lot(1300)); fireCollection('meds', [MED]); });
  expect(await screen.findByText('เหลือ 1,300')).toBeInTheDocument();
  act(() => { fireCollection('lots', lot(1000)); });
  expect(await screen.findByText('เหลือ 1,000')).toBeInTheDocument();
});
