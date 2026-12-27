import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import ReceiveScreen from './ReceiveScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';

const base = { code: 'MED-0001', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };

describe('Receive — สถานะรอบเบิก + รายการที่ชีตเดิมมีแต่แอปพิมพ์ให้ไม่ได้', () => {
  it('shows the open round, lists sheet lines with no drug in the app, and sheet drugs switched off in the app', async () => {
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    // M036 (ALLOPURINOL) is on the old sheet but switched off here
    fireCollection('meds', [{ ...base, id: 'M036', name: 'ALLOPURINOL 100 mg', active: false }, { ...base, id: 'M029', name: 'Acyclovir 400 mg', active: true }]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('lots', []); fireCollection('pendingReceives', []);
    const round = await screen.findByTestId('requisition-round');
    expect(round).toHaveTextContent(/รอบเบิกที่ [12]|รอบที่ [12]/);
    const gaps = screen.getByTestId('requisition-gaps');
    expect(gaps).toHaveTextContent('ไม่มียานี้ในแอป');
    expect(gaps).toHaveTextContent('Levetiracetam');
    expect(gaps).toHaveTextContent('ปิดใช้งานในแอป');
    expect(gaps).toHaveTextContent('ALLOPURINOL 100 mg');
  });

  it('counts a sheet printed this round even when every quantity on it was 0 (no med lines to remember)', async () => {
    for (const c of ['tab', 'liquid', 'injection', 'external']) seedDoc('whRequestRounds/' + c, { printedAt: Date.now(), printedBy: 'x', lines: {}, sentOn: 'unknown' });
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...base, id: 'M029', name: 'Acyclovir 400 mg', active: true }]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('lots', []); fireCollection('pendingReceives', []);
    await waitFor(() => expect(screen.getByTestId('requisition-round')).toHaveAttribute('data-tone', 'green'));
    expect(screen.getByTestId('requisition-round')).toHaveTextContent(/ออกใบขอเบิก \S+ \d\d รอบที่ [12] ครบแล้ว/);
  });

  it('only some category sheets printed this round → not done: says how many and which are still missing', async () => {
    seedDoc('whRequestRounds/tab', { printedAt: Date.now(), printedBy: 'x', lines: {} });
    seedDoc('whRequestRounds/liquid', { printedAt: Date.now(), printedBy: 'x', lines: {} });
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...base, id: 'M029', name: 'Acyclovir 400 mg', active: true }]);
    fireEvent.click(await screen.findByTestId('recv-tab-order'));
    fireCollection('lots', []); fireCollection('pendingReceives', []);
    await waitFor(() => expect(screen.getByTestId('requisition-round')).toHaveTextContent('2/4 หมวด'));
    expect(screen.getByTestId('requisition-round')).toHaveAttribute('data-tone', 'amber');
    expect(screen.getByTestId('requisition-round')).toHaveTextContent(/ยังไม่ออก: ฉีด, /);
  });
});
