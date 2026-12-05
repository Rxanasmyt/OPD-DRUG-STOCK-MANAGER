// A recount ("นับสต็อก") is neither a receipt nor an issue: on the card it must NOT sit in รับ / จ่าย (it made a count that found 30 fewer look like 30 dispensed).
// It gets its own "ปรับ" treatment in every view, and a cancelled receipt stays in รับ as a negative amount.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SubstockCardScreen from './SubstockCardScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 1000, parFloor: 100, floor: 50, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };
const D = 86400000; const now = Date.now();
const TXS = [
  { id: 't1', type: 'receive_from_central', name: MED.name, medId: 'm1', qty: 1000, unit: 'เม็ด', from: 'คลังยาใหญ่', to: 'substock', note: 'ใบเบิก REQ-1', by: 'ภก.หนึ่ง', ts: now - 5 * D },
  { id: 't2', type: 'count', name: MED.name, medId: 'm1', qty: -30, unit: 'เม็ด', loc: 'substock', note: 'นับได้ 970 (น้อยกว่าในระบบ 30)', by: 'ภก.หนึ่ง', ts: now - 3 * D },
  { id: 't3', type: 'transfer_to_floor', name: MED.name, medId: 'm1', qty: 200, unit: 'เม็ด', from: 'substock', to: 'floor', note: 'FEFO lot A1 (200)', by: 'ภก.หนึ่ง', ts: now - 2 * D },
];

async function open() {
  const user = userEvent.setup();
  renderWithApp(<SubstockCardScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  fireCollection('lots', [{ id: 'l1', medId: 'm1', qty: 770, lotNo: 'A1', exp: now + 400 * D }]);
  seedCollection('txs', TXS);
  await user.type(screen.getByPlaceholderText('ค้นหาชื่อยา'), 'Paracetamol');
  await user.click(await screen.findByText(MED.name));
}
beforeEach(() => localStorage.removeItem('opd-card-view'));
afterEach(() => localStorage.removeItem('opd-card-view'));

describe('stock card — a recount is not a receipt or an issue', () => {
  it('paper card: รับ and จ่าย stay empty on the count line; the change is a small "ปรับ −30" note and the balance carries the new figure', async () => {
    await open();
    const sheet = await screen.findByTestId('paper-ledger');
    const rows = Array.from(sheet.querySelectorAll('tr.pc-row'));
    const count = rows.find((r) => r.getAttribute('data-type') === 'count')!;
    expect(count.querySelector('.pc-in')).toBeEmptyDOMElement();
    expect(count.querySelector('.pc-out')).toBeEmptyDOMElement();
    expect(count.querySelector('.pc-src')).toHaveTextContent('นับสต็อก');
    expect(within(count as HTMLElement).getByTestId('paper-adj')).toHaveTextContent('ปรับ −30');
    expect(count.querySelector('.pc-bal')).toHaveTextContent('970');
    // real issues still land in จ่าย
    const issue = rows.find((r) => r.getAttribute('data-type') === 'transfer_to_floor')!;
    expect(issue.querySelector('.pc-out')).toHaveTextContent('200');
  });

  it('list view: the count line shows one amber "ปรับยอด" cell instead of a number under จ่าย', async () => {
    await open();
    await screen.findByTestId('paper-ledger');
    fireEvent.click(screen.getByTestId('view-list'));
    const cell = await screen.findByTestId('adj-cell');
    expect(cell).toHaveTextContent('ปรับยอด (ไม่ใช่รับ/จ่าย)');
    expect(cell).toHaveTextContent('−30');
  });
});
