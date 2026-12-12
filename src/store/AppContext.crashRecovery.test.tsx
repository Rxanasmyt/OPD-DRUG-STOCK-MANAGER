// Regression test for a real audit finding: "Fill-cart / receive-cart state has zero crash/
// refresh protection" — the เติมหน้างาน cart and the รับเข้า recvItems list could represent
// several minutes of real staff work (walking the shelves deciding quantities) but lived purely
// in memory, lost with no warning on a crash/refresh/accidental navigation before the final
// commit. AppContext.tsx now persists both to localStorage (keyed by uid, so a shared tablet
// never leaks one person's in-progress cart to the next signed-in person) and restores them the
// moment that uid signs back in. See AppContext.tsx's own "crash recovery" comment.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import Toast from '../components/Toast';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
};

function CartHarness() {
  const { state, setCartQty } = useApp();
  return (
    <div>
      <button onClick={() => setCartQty(MED.id, '7')}>set-qty-7</button>
      <div data-testid="cartQty">{state.cart[MED.id] ?? ''}</div>
    </div>
  );
}

describe('cart/recvItems — crash recovery regression', () => {
  it('restores an in-progress cart after a simulated crash/reload for the SAME uid', async () => {
    const user = userEvent.setup();
    const first = renderWithApp(<CartHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 30 * 86400000 }]);

    await user.click(screen.getByRole('button', { name: 'set-qty-7' }));
    await waitFor(() => expect(screen.getByTestId('cartQty').textContent).toBe('7'));

    // Simulate a crash/refresh: tear down the whole React tree (AppProvider and all) without
    // ever going through logout — localStorage is the only thing that survives this.
    first.unmount();

    const second = renderWithApp(<><CartHarness /><Toast /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 30 * 86400000 }]);

    // Without the fix, this would come back empty — exactly the lost-shelf-walk scenario.
    await waitFor(() => expect(screen.getByTestId('cartQty').textContent).toBe('7'));
    await screen.findByText(/กู้ตะกร้าเติมหน้างาน.*คืนแล้ว/);
    second.unmount();
  });

  it('never shows one uid\'s in-progress cart to a DIFFERENT uid signing in on the same device', async () => {
    const user = userEvent.setup();
    const first = renderWithApp(<CartHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 30 * 86400000 }]);
    await user.click(screen.getByRole('button', { name: 'set-qty-7' }));
    await waitFor(() => expect(screen.getByTestId('cartQty').textContent).toBe('7'));
    first.unmount();

    // A different person signs in on this same (shared tablet) session — must start clean.
    const second = renderWithApp(<CartHarness />);
    await signInAs('u2', { role: 'tech', name: 'เทค สอง', username: 'tech2' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 30 * 86400000 }]);

    expect(screen.getByTestId('cartQty').textContent).toBe('');
    second.unmount();
  });

  it('persists immediately on every change (not debounced), and clears on logout so it never resurfaces for the next person', async () => {
    const user = userEvent.setup();
    function LogoutHarness() {
      const { logout } = useApp();
      return <button onClick={logout}>logout</button>;
    }
    const first = renderWithApp(<><CartHarness /><LogoutHarness /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    fireCollection('lots', [{ id: 'l1', medId: MED.id, qty: 100, lotNo: 'L1', exp: Date.now() + 30 * 86400000 }]);
    await user.click(screen.getByRole('button', { name: 'set-qty-7' }));
    await waitFor(() => expect(screen.getByTestId('cartQty').textContent).toBe('7'));

    expect(localStorage.getItem('opd-cart-u1')).not.toBeNull();
    const stored = JSON.parse(localStorage.getItem('opd-cart-u1')!);
    expect(stored.value[MED.id]).toBe(7);

    await user.click(screen.getByRole('button', { name: 'logout' }));
    await waitFor(() => {
      const after = JSON.parse(localStorage.getItem('opd-cart-u1')!);
      expect(Object.keys(after.value).length).toBe(0);
    });
    first.unmount();
  });
});

// Same crash-protection as cart/recvItems above, extended to the ตะกร้าคืนยา (return cart) added
// for "ผู้ป่วย HN 1 คนคืนยาหลายๆตัว" — a half-built return batch (several drugs already added
// for one patient) is exactly the kind of several-minutes-of-real-work state that must survive
// an accidental refresh the same way a fill-cart does.
function ReturnCartHarness() {
  const { state, addToReturnCart, pickAdjType, pickAdjMed, setAdjQty, setAdjReason, setAdjHn } = useApp();
  return (
    <div>
      <button onClick={() => pickAdjType('return')}>pick-return-type</button>
      <button onClick={() => setAdjHn('1234567')}>set-hn</button>
      <button onClick={() => pickAdjMed(MED.id)}>pick-med</button>
      <button onClick={() => setAdjQty('5')}>set-qty-5</button>
      <button onClick={() => setAdjReason('ไม่ประสงค์รับยา')}>set-reason</button>
      <button onClick={addToReturnCart}>add-to-cart</button>
      <div data-testid="cartLen">{state.returnCart.length}</div>
      <div data-testid="hn">{state.adjHn}</div>
    </div>
  );
}

describe('returnCart — crash recovery regression', () => {
  it('restores an in-progress return batch (cart) after a simulated crash/reload for the SAME uid, but never persists HN (patient-identifying PII)', async () => {
    const user = userEvent.setup();
    const first = renderWithApp(<ReturnCartHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    await user.click(screen.getByRole('button', { name: 'pick-return-type' }));
    await user.click(screen.getByRole('button', { name: 'set-hn' }));
    await user.click(screen.getByRole('button', { name: 'pick-med' }));
    await user.click(screen.getByRole('button', { name: 'set-qty-5' }));
    await user.click(screen.getByRole('button', { name: 'set-reason' }));
    await user.click(screen.getByRole('button', { name: 'add-to-cart' }));
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));

    // Simulate a crash/refresh — tear down the whole tree without going through logout.
    first.unmount();

    const second = renderWithApp(<><ReturnCartHarness /><Toast /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    // Without the fix, this would come back empty — the whole batch lost.
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));
    await screen.findByText(/กู้ตะกร้าคืนยา.*คืนแล้ว/);
    second.unmount();
  });

  // Bug fix (audit finding): adjHn (the patient's HN — real identifying info, not a UI-only
  // field) used to be written into THIS SAME persisted snapshot (AdjPersisted) as adjMed/adjQty/
  // adjReason/adjNote, sitting in plaintext localStorage for up to 8h. The test right above
  // never actually exercised that restore path: addToReturnCart clears adjMed back to null, so
  // AppContext's `hasAdj = !!adj?.adjMed` restore gate is false by the time the crash happens —
  // nothing in AdjPersisted gets restored either way once a drug has been added to the cart.
  // The real exposure is the CURRENT, not-yet-added drug (adjMed still set) — med/qty/reason
  // must still come back (that's the whole point of this crash-recovery feature), but adjHn must
  // NOT, closing the PII exposure without losing the rest of the feature's value.
  it('restores the in-progress (not yet added) drug fields after crash/reload, but never restores HN', async () => {
    const user = userEvent.setup();
    const first = renderWithApp(<ReturnCartHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    await user.click(screen.getByRole('button', { name: 'pick-return-type' }));
    await user.click(screen.getByRole('button', { name: 'set-hn' }));
    await user.click(screen.getByRole('button', { name: 'pick-med' }));
    await user.click(screen.getByRole('button', { name: 'set-qty-5' }));
    await user.click(screen.getByRole('button', { name: 'set-reason' }));
    // Deliberately NOT clicking add-to-cart — this is the still-in-progress state (adjMed set)
    // that AdjPersisted actually protects.
    await waitFor(() => expect(screen.getByTestId('hn').textContent).toBe('1234567'));

    first.unmount();

    const second = renderWithApp(<ReturnCartHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    // The drug/qty/reason survive the crash (the feature's real purpose) — proven by actually
    // being able to add straight to cart with no re-picking (addToReturnCart's own guard clause
    // blocks the add entirely if med/qty/reason aren't all set).
    await user.click(screen.getByRole('button', { name: 'add-to-cart' }));
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));
    // ...but the HN does not — it comes back empty even though it was '1234567' before the crash.
    expect(screen.getByTestId('hn').textContent).toBe('');
    second.unmount();
  });

  it('clears the return cart on logout so it never resurfaces for the next person', async () => {
    const user = userEvent.setup();
    function LogoutHarness() {
      const { logout } = useApp();
      return <button onClick={logout}>logout</button>;
    }
    const first = renderWithApp(<><ReturnCartHarness /><LogoutHarness /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    await user.click(screen.getByRole('button', { name: 'pick-return-type' }));
    await user.click(screen.getByRole('button', { name: 'set-hn' }));
    await user.click(screen.getByRole('button', { name: 'pick-med' }));
    await user.click(screen.getByRole('button', { name: 'set-qty-5' }));
    await user.click(screen.getByRole('button', { name: 'set-reason' }));
    await user.click(screen.getByRole('button', { name: 'add-to-cart' }));
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));

    await user.click(screen.getByRole('button', { name: 'logout' }));
    await waitFor(() => {
      const after = JSON.parse(localStorage.getItem('opd-returncart-u1')!);
      expect(after.value.length).toBe(0);
    });
    first.unmount();
  });
});

describe('returnCart restored after a reload — HN confirmation', () => {
  function SaveHarness() {
    const { state, addToReturnCart, pickAdjType, pickAdjMed, setAdjQty, setAdjReason, setAdjHn, commitReturnCart, respondConfirm } = useApp();
    return (
      <div>
        <button onClick={() => pickAdjType('return')}>pick-return-type</button>
        <button onClick={() => setAdjHn('1111')}>set-hn-1111</button>
        <button onClick={() => setAdjHn('2222')}>set-hn-2222</button>
        <button onClick={() => pickAdjMed(MED.id)}>pick-med</button>
        <button onClick={() => setAdjQty('5')}>set-qty-5</button>
        <button onClick={() => setAdjReason('ไม่ประสงค์รับยา')}>set-reason</button>
        <button onClick={addToReturnCart}>add-to-cart</button>
        <button onClick={() => void commitReturnCart()}>save-cart</button>
        <button onClick={() => respondConfirm(false)}>answer-no</button>
        <div data-testid="cartLen">{state.returnCart.length}</div>
        <div data-testid="confirm">{state.confirmDialog?.message ?? ''}</div>
      </div>
    );
  }
  it('asks to confirm the HN before saving a cart that came back from a reload (HN itself is never stored)', async () => {
    const user = userEvent.setup();
    const first = renderWithApp(<SaveHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    for (const b of ['pick-return-type', 'set-hn-1111', 'pick-med', 'set-qty-5', 'set-reason', 'add-to-cart']) await user.click(screen.getByRole('button', { name: b }));
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));
    first.unmount();

    const second = renderWithApp(<SaveHarness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await waitFor(() => expect(screen.getByTestId('cartLen').textContent).toBe('1'));
    await user.click(screen.getByRole('button', { name: 'set-hn-2222' }));
    await user.click(screen.getByRole('button', { name: 'save-cart' }));
    await waitFor(() => expect(screen.getByTestId('confirm').textContent).toContain('HN 2222'));
    expect(screen.getByTestId('confirm').textContent).toContain('กู้คืน');
    await user.click(screen.getByRole('button', { name: 'answer-no' }));
    // declined → nothing saved, the cart is still there for the right patient
    await waitFor(() => expect(screen.getByTestId('confirm').textContent).toBe(''));
    expect(screen.getByTestId('cartLen').textContent).toBe('1');
    second.unmount();
  });
});
