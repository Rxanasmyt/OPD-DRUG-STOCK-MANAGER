// The stock card's ledger can be shown as the familiar yellow paper card (default) or the plain list; same rows/numbers either way.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SubstockCardScreen from './SubstockCardScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 50, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const D = 86400000; const now = Date.now();
const TXS = [
  { id: 't1', type: 'receive_from_central', name: MED.name, medId: 'm1', qty: 1000, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', note: 'ใบเบิก REQ-1 · lot A1', by: 'ภก.หนึ่ง', ts: now - 5 * D },
  { id: 't2', type: 'transfer_to_floor', name: MED.name, medId: 'm1', qty: 200, unit: 'เม็ด', from: 'substock', to: 'floor', note: 'FEFO lot A1 (200)', by: 'ภก.หนึ่ง', ts: now - 2 * D },
];

async function open() {
  const user = userEvent.setup();
  renderWithApp(<SubstockCardScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  // live substock 800 = 1,000 received − 200 issued: the ledger's running balance is walked back from the live number
  fireCollection('lots', [{ id: 'l1', medId: 'm1', qty: 800, lotNo: 'A1', exp: now + 400 * D }]);
  seedCollection('txs', TXS);
  await user.type(screen.getByPlaceholderText('ค้นหาชื่อยา'), 'Paracetamol');
  await user.click(await screen.findByText(MED.name));
  return user;
}
beforeEach(() => localStorage.removeItem('opd-card-view'));
afterEach(() => localStorage.removeItem('opd-card-view'));

describe('SubstockCardScreen — paper card view', () => {
  it('is the default: ruled sheet with the paper column heads, receipt / issue / running balance per line (oldest first)', async () => {
    await open();
    const sheet = await screen.findByTestId('paper-ledger');
    for (const h of ['วัน/เดือน/ปี', 'รับ', 'จ่าย', 'คงเหลือ']) expect(within(sheet).getByRole('columnheader', { name: h })).toBeInTheDocument();
    expect(within(sheet).getByRole('columnheader', { name: /^รายการ/ })).toBeInTheDocument();
    const rows = within(sheet).getAllByRole('row').slice(1); // minus the head row
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('1,000'); // receipt line: in 1,000 → balance 1,000
    expect(rows[1]).toHaveTextContent('200');   // issue line
    expect(rows[1]).toHaveTextContent('800');   // balance after
    expect(rows[0]!.querySelector('.pc-in')).toHaveTextContent('1,000');
    expect(rows[1]!.querySelector('.pc-out')).toHaveTextContent('200');
    expect(rows[1]!.querySelector('.pc-bal')).toHaveTextContent('800');
  });

  it('keeps the traceable "label — note" text on every line (same as the list and the printed card)', async () => {
    await open();
    const sheet = await screen.findByTestId('paper-ledger');
    expect(within(sheet).getByText(/เติมหน้างาน — FEFO lot A1 \(200\)/)).toBeInTheDocument();
    expect(within(sheet).getByText(/รับจากคลังใหญ่ — ใบเบิก REQ-1/)).toBeInTheDocument();
  });

  it('switches to the list view and remembers the choice on this device', async () => {
    const user = await open();
    await screen.findByTestId('paper-ledger');
    fireEvent.click(screen.getByTestId('view-list'));
    await waitFor(() => expect(screen.queryByTestId('paper-ledger')).not.toBeInTheDocument());
    expect(screen.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('opd-card-view')).toBe('list');
    fireEvent.click(screen.getByTestId('view-paper'));
    expect(await screen.findByTestId('paper-ledger')).toBeInTheDocument();
    void user;
  });
});
