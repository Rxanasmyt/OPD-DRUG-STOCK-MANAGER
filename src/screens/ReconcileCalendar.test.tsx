// Month calendar of HOSxP file attachment: which days have a file, which don't, and — tapping a
// day — which regularly-dispensed meds were not deducted and why. Time is pinned to a real
// Thursday (2026-01-08) so the weekday/weekend classification is deterministic.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ReconcileCalendar from './ReconcileCalendar';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, fireDoc, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { setDoc } from 'firebase/firestore';

const DAY = 86400000;
const NOW = Date.UTC(2026, 0, 8, 12, 0) - 7 * 3600000; // Thu 8 Jan 2026 noon, Bangkok
beforeEach(() => vi.setSystemTime(NOW));
afterEach(() => vi.useRealTimers());

const MED = (id: string, name: string) => ({
  id, code: 'C-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 500, parFloor: 100, floor: 40, bin: 'A' + id, used30: 300, usedPrev30: 300, volatility: 0, dispenseDays30: 20,
});
const MED_A = MED('1', 'Paracetamol 500mg');
const MED_B = MED('2', 'Amlodipine 5mg');

async function setup(role: 'admin' | 'pharm' = 'admin') {
  const user = userEvent.setup();
  renderWithApp(<ReconcileCalendar onFixMed={() => {}} />);
  await signInAs('u1', { role, name: 'ทดสอบ Admin', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED_A, MED_B]);
  seedCollection('txs', [
    { type: 'reconcile_hosxp', qty: -1, medId: '1', ts: NOW - 1 * DAY },  // Wed 7 Jan: both meds -> attached
    { type: 'reconcile_hosxp', qty: -1, medId: '2', ts: NOW - 1 * DAY },
    { type: 'reconcile_hosxp', qty: -1, medId: '1', ts: NOW - 2 * DAY },  // Tue 6 Jan: only A -> partial
  ]);
  return user;
}

describe('ReconcileCalendar', () => {
  it('colours each day of the month by attach status', async () => {
    await setup();
    // meds arrive after mount → a quiet debounced refresh (1.5s) rather than an instant blank refetch
    await waitFor(() => expect(screen.getByRole('button', { name: /^7 มกราคม — แนบแล้ว$/ })).toHaveAttribute('data-status', 'attached'), { timeout: 4000 });
    expect(screen.getByRole('button', { name: /^6 มกราคม — แนบแล้วแต่ตัดไม่ครบ$/ })).toHaveAttribute('data-status', 'partial');
    expect(screen.getByRole('button', { name: /^5 มกราคม — ยังไม่แนบ$/ })).toHaveAttribute('data-status', 'missing');
    expect(screen.getByRole('button', { name: /^4 มกราคม — วันหยุด/ })).toHaveAttribute('data-status', 'weekend');
    expect(screen.getByRole('button', { name: /^8 มกราคม — วันนี้/ })).toHaveAttribute('data-status', 'today');
  });

  it('shows which med was not deducted, with its reason, when a partial day is tapped', async () => {
    const user = await setup();
    await user.click(await screen.findByRole('button', { name: /^6 มกราคม — แนบแล้วแต่ตัดไม่ครบ$/ }, { timeout: 4000 }));
    const detail = screen.getByTestId('reconcile-day-detail');
    expect(detail).toHaveTextContent(MED_B.name);
    expect(detail).not.toHaveTextContent(MED_A.name);
    // No persisted report for this day -> an honest "unknown", not an invented cause.
    expect(detail).toHaveTextContent('ไม่ทราบสาเหตุ');
  });

  it('shows whether the day\'s file looks complete (no baseline in a tiny fixture → says it cannot tell, never "complete")', async () => {
    const user = await setup();
    await user.click(await screen.findByRole('button', { name: /^6 มกราคม — แนบแล้วแต่ตัดไม่ครบ$/ }, { timeout: 4000 }));
    const box = await screen.findByTestId('file-completeness');
    expect(box).toHaveAttribute('data-verdict', 'unknown');
    expect(box).toHaveTextContent('พิสูจน์ 100% ไม่ได้');
  });

  it('says plainly that no file was attached on a missing day', async () => {
    const user = await setup();
    await user.click(await screen.findByRole('button', { name: /^5 มกราคม — ยังไม่แนบ$/ }));
    expect(screen.getByTestId('reconcile-day-detail')).toHaveTextContent('ยังไม่มีการแนบไฟล์ HOSxP');
  });
});

describe('ReconcileCalendar — admin marks a day as already reconciled (file saved under a wrong date)', () => {
  const DAY5 = /^5 มกราคม — ยังไม่แนบ$/;
  it('an admin can mark a "ยังไม่แนบ" day; it writes one entry to meta/settings and never touches stock', async () => {
    const user = await setup();
    await user.click(await screen.findByRole('button', { name: DAY5 }, { timeout: 4000 }));
    await user.click(screen.getByTestId('ack-day'));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    const [, data, opts] = (setDoc as unknown as { mock: { calls: unknown[][] } }).mock.calls.slice(-1)[0]!;
    expect(opts).toEqual({ merge: true });
    const acks = (data as { reconcileAcks: { iso: string; by: string; note: string }[] }).reconcileAcks;
    expect(acks).toHaveLength(1);
    expect(acks[0]).toMatchObject({ iso: '2026-01-05' });
    expect(acks[0]!.note).toContain('ตัดยอดไปแล้ว');
  });
  it('a marked day shows as attached (✓*, no ✗), explains itself, and the mark can be removed', async () => {
    const user = await setup();
    await screen.findByRole('button', { name: DAY5 }, { timeout: 4000 });
    fireDoc('meta/settings', { reconcileAcks: [{ iso: '2026-01-05', by: 'ผู้ดูแล', ts: NOW, note: 'ตัดยอดไปแล้วในไฟล์ที่บันทึกวันที่ผิด' }] });
    const btn = await screen.findByRole('button', { name: /^5 มกราคม — แนบแล้ว$/ }, { timeout: 4000 });
    expect(btn).toHaveAttribute('data-status', 'attached');
    expect(btn.textContent).toContain('✓*');
    expect(btn.textContent).not.toContain('✗');
    await user.click(btn);
    expect(screen.getByTestId('ack-note')).toHaveTextContent('ผู้ดูแล');
    expect(screen.getByTestId('ack-note')).toHaveTextContent('ไม่เปลี่ยนยอดสต็อก');
    await user.click(screen.getByTestId('unack-day'));
    await waitFor(() => {
      const last = (setDoc as unknown as { mock: { calls: unknown[][] } }).mock.calls.slice(-1)[0]!;
      expect((last[1] as { reconcileAcks: unknown[] }).reconcileAcks).toEqual([]);
    });
  });
  it('a pharmacist (not admin) cannot mark or unmark', async () => {
    const user = await setup('pharm');
    await user.click(await screen.findByRole('button', { name: DAY5 }, { timeout: 4000 }));
    expect(screen.queryByTestId('ack-day')).toBeNull();
  });
});

