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

async function open(liveQty = 800) {
  const user = userEvent.setup();
  renderWithApp(<SubstockCardScreen />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  // live substock 800 = 1,000 received − 200 issued: the ledger's running balance is walked back from the live number
  fireCollection('lots', [{ id: 'l1', medId: 'm1', qty: liveQty, lotNo: 'A1', exp: now + 400 * D }]);
  seedCollection('txs', TXS);
  await user.type(screen.getByPlaceholderText('ค้นหาชื่อยา'), 'Paracetamol');
  await user.click(await screen.findByText(MED.name));
  return user;
}
beforeEach(() => localStorage.removeItem('opd-card-view'));
afterEach(() => localStorage.removeItem('opd-card-view'));

describe('SubstockCardScreen — paper card view', () => {
  it('is the default and reproduces the real card: header band with the code + name, วันที่ · รับ · หน่วยเบิก · จ่าย · คงเหลือ, ยอดยกมา, then the entries oldest-first', async () => {
    await open();
    const sheet = await screen.findByTestId('paper-ledger');
    expect(sheet.querySelector('.pc-band')).toHaveTextContent('MED-0001'); // warehouse code when set, else the app code
    expect(sheet.querySelector('.pc-band')).toHaveTextContent('Paracetamol 500mg');
    expect(sheet).toHaveTextContent('โรงพยาบาลกรงปินัง');
    expect(sheet).toHaveTextContent('ขนาดบรรจุ');
    for (const h of ['วันที่', 'รับ', 'หน่วยเบิก', 'จ่าย', 'คงเหลือ']) expect(within(sheet).getByRole('columnheader', { name: h })).toBeInTheDocument();
    // opening balance = balance before the first entry (1,000 received → balance 1,000 → opening 0)
    expect(sheet.querySelector('.pc-open')).toHaveTextContent('ยอดยกมา');
    const rows = Array.from(sheet.querySelectorAll('tr.pc-row'));
    expect(rows).toHaveLength(2);
    expect(rows[0]!.querySelector('.pc-in')).toHaveTextContent('1,000');
    expect(rows[0]!.querySelector('.pc-src')).toHaveTextContent('คลังยาใหญ่');
    expect(rows[1]!.querySelector('.pc-out')).toHaveTextContent('200');
    expect(rows[1]!.querySelector('.pc-src')).toHaveTextContent('หน้างาน');
    expect(rows[1]!.querySelector('.pc-bal')).toHaveTextContent('800');
  });

  it('writes dates as handwritten d/m/yy (Buddhist-era) and pads the sheet with blank ruled lines like the pre-printed card', async () => {
    await open();
    const sheet = await screen.findByTestId('paper-ledger');
    const first = sheet.querySelector('tr.pc-row .pc-date')!.textContent!;
    expect(first).toMatch(/^\d{1,2}\/\d{1,2}\/\d{2}$/);
    expect(sheet.querySelectorAll('tr.pc-blank').length).toBeGreaterThanOrEqual(3);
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

  it('shows a negative running balance WITH its sign (log and live stock disagree) instead of a plain-looking number', async () => {
    await open(300); // 1,000 received − 200 issued should leave 800, but the live stock is 300 → the walk back from live gives opening −500
    const sheet = await screen.findByTestId('paper-ledger');
    expect(sheet.querySelector('.pc-open .pc-bal')).toHaveTextContent('-500');
  });
});

describe('SubstockCardScreen — ตรวจสอบยอดย้อนหลัง', () => {
  it('offers to load the whole history; once loaded, says the summed history matches the live stock and lists each fiscal year', async () => {
    const user = await open(800);
    const box = await screen.findByTestId('card-audit');
    expect(box).toHaveTextContent('~13 เดือน');
    await user.click(within(box).getByTestId('audit-run'));
    const verdict = await screen.findByTestId('audit-verdict');
    expect(verdict).toHaveTextContent('ตรงกับยอดจริงทุกหน่วย');
    expect(verdict).toHaveTextContent('2 รายการ');
    const years = screen.getByTestId('audit-years');
    expect(within(years).getAllByRole('row').length).toBeGreaterThanOrEqual(2); // header + ≥ 1 fiscal year
    expect(years).toHaveTextContent('800'); // closing balance
  });

  it('flags a difference (log vs live) with the amount and where the balance first went negative', async () => {
    const user = await open(300); // log says 800, the shelf says 300
    await user.click(await screen.findByTestId('audit-run'));
    const verdict = await screen.findByTestId('audit-verdict');
    expect(verdict).toHaveTextContent('⚠');
    expect(verdict).toHaveTextContent('ต่างกัน −500');
  });
});
