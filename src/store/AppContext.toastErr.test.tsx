// Regression test for a real gap found by audit ("ปลอดภัย ถูกต้อง" — safety/correctness pass):
// toastErr (AppContext.tsx, see its own doc comment) is the ONE place that tells a user "no
// internet signal — not saved yet" on a timeout/offline write, instead of a flat generic
// failure message, and feeds the double-submit-on-timeout guard (see guardOnce's own regression
// tests). Several write actions had plain `catch (e) { console.error(e); toast('...'); }`
// instead — silently losing that connection-specific feedback despite using the same
// withTimeout()-wrapped writes every sibling action already surfaces correctly through
// toastErr. Fixed: applyOnePar, updateGlobalSettings, updateMedFull, toggleMedActive,
// startStockHold, endStockHold, scrapLot, setUserRole, toggleUserActive. This covers a plain
// updateDoc-based one (toggleMedActive) and a transaction-based one (scrapLot) — the two
// distinct write mechanisms among the nine fixed.
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { updateDoc, runTransaction } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import ConfirmDialog from '../components/ConfirmDialog';
import { TimeoutError } from '../utils/timeout';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { asMedId, asLotId } from '../types';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
};

function ToggleMedActiveHarness() {
  const { toggleMedActive } = useApp();
  return <button onClick={() => toggleMedActive(MED.id)}>toggle-active</button>;
}

function ScrapLotHarness() {
  const { scrapLot } = useApp();
  return <button onClick={() => scrapLot(asLotId('lot1'))}>scrap-lot</button>;
}

/** What goes through utils/sendOnce is sent again by itself: failing it for good takes every try. */
const failEvery = (err: Error, tries: number) => { for (let i = 0; i < tries; i++) vi.mocked(runTransaction).mockRejectedValueOnce(err); };
const LOST = 3, REFUSED = 2;

describe('toggleMedActive — toastErr regression (plain updateDoc write)', () => {
  it('shows the connection-specific message on a timeout, not a flat generic failure', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ToggleMedActiveHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    vi.mocked(updateDoc).mockRejectedValueOnce(new TimeoutError());
    await user.click(await screen.findByText('toggle-active'));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' })); // MED still has floor stock → asks first

    await screen.findByText(/การเชื่อมต่อช้าเกินไปหรือขาดหาย/);
    expect(screen.queryByText('เปลี่ยนสถานะไม่สำเร็จ')).not.toBeInTheDocument();
  });

  it('asks before deactivating a med that still has stock, and does nothing if declined', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ToggleMedActiveHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    vi.mocked(updateDoc).mockClear();
    await user.click(await screen.findByText('toggle-active'));
    await screen.findByText(/ยานี้ยังมียอดคงเหลือ/);
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(vi.mocked(updateDoc)).not.toHaveBeenCalled();
  });

  it('deactivates an empty med without asking', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ToggleMedActiveHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...MED, floor: 0 }]);
    vi.mocked(updateDoc).mockClear();
    await user.click(await screen.findByText('toggle-active'));
    await waitFor(() => expect(vi.mocked(updateDoc)).toHaveBeenCalled());
  });
});

describe('scrapLot — toastErr regression (transaction-based write)', () => {
  it('shows the connection-specific message on a timeout, not a flat generic failure', async () => {
    const user = userEvent.setup();
    const LOT = { id: 'lot1', medId: MED.id, lotNo: 'L1', qty: 10, exp: Date.now() + 86400000 };
    renderWithApp(<><ScrapLotHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [LOT]);

    failEvery(new TimeoutError(), LOST);
    await user.click(await screen.findByText('scrap-lot'));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));

    await screen.findByText(/เน็ตยังไม่กลับมา .*ไม่ลงซ้ำ/);
    expect(screen.queryByText('ตัด lot ไม่สำเร็จ ลองใหม่อีกครั้ง')).not.toBeInTheDocument();
  });
});

// Real-world report: "เติมหน้างานไม่สำเร็จ ลองใหม่อีกครั้ง" repeated on every retry for a specific
// med — a firestore.rules rejection (permission-denied) under the hood, but the flat fallback
// toast gave zero clue that's what it was, and this app's primary real device (a phone/tablet on
// the floor) has no DevTools console to read console.error(e) from. Appending the raw Firestore
// error code to every OTHER (non-timeout, non-offline) toastErr fallback turns the toast itself
// into the diagnostic signal — see toastErr's own doc comment.
describe('toastErr — unrecognized Firestore error code regression', () => {
  it('appends the raw error code to the fallback message for a code neither timeout nor offline already covers', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ScrapLotHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'lot1', medId: MED.id, lotNo: 'L1', qty: 10, exp: Date.now() + 86400000 }]);

    const err = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    failEvery(err, REFUSED);
    await user.click(await screen.findByText('scrap-lot'));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));

    await screen.findByText('ตัด lot ไม่สำเร็จ ลองใหม่อีกครั้ง (permission-denied)');
  });

  it('never appends a code to the connection-specific offline/timeout messages', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ScrapLotHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'lot1', medId: MED.id, lotNo: 'L1', qty: 10, exp: Date.now() + 86400000 }]);

    const err = Object.assign(new Error('offline'), { code: 'unavailable' });
    failEvery(err, LOST);
    await user.click(await screen.findByText('scrap-lot'));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));

    await screen.findByText(/^เน็ตยังไม่กลับมา[^()]*$/);
  });
});

// Real-world report: "เติมหน้างานไม่สำเร็จ (resource-exhausted)" repeating on every retry for one
// med, with scanMedCountTsIssues confirming no corrupt data — i.e. Firestore itself refusing the
// request (daily quota, or this device's local IndexedDB cache full), not this app's rules or
// data. Distinguishing this from the generic code-appended fallback (see toastErr's own doc
// comment) matters because "try again" is not the fix here the way it is for a dropped connection.
describe('toastErr — resource-exhausted regression', () => {
  it('shows the quota/local-storage-specific message, not the bare code-appended fallback', async () => {
    const user = userEvent.setup();
    renderWithApp(<><ScrapLotHarness /><Toast /><ConfirmDialog /></>);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'lot1', medId: MED.id, lotNo: 'L1', qty: 10, exp: Date.now() + 86400000 }]);

    const err = Object.assign(new Error('Resource exhausted'), { code: 'resource-exhausted' });
    failEvery(err, REFUSED);
    await user.click(await screen.findByText('scrap-lot'));
    await user.click(await screen.findByRole('button', { name: 'ยืนยัน' }));

    await screen.findByText(/เกินขีดจำกัดการใช้งานชั่วคราว \(resource-exhausted\)/);
    expect(screen.queryByText('ตัด lot ไม่สำเร็จ ลองใหม่อีกครั้ง (resource-exhausted)')).not.toBeInTheDocument();
  });
});
