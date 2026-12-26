// Regression test for a real request: "ทำยังไงให้การเบิกเติมยาเสถียรที่สุด" (part 2 — "ติดตามผล
// หลังปรับ par ว่านิ่งจริงไหม") — applyOnePar/applyAllSuggested used to write only the new par
// numbers, with logAudit's free-text note as the only trace. Neither lets a later report ask
// "did THIS specific change actually calm down?" — this locks in the durable, structured
// parAdjustments record both actions now also write, through the real AppProvider/useApp()
// plumbing (not a hand-mocked context) via renderWithApp + firebaseTestDouble.
import { describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDoc } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, getLastBatchWrites } from '../test-utils/firebaseTestDouble';
import { asMedId, type Med } from '../types';
import { suggestPar } from './selectors';

const MED = {
  id: asMedId('m1'), code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 2, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1',
  used30: 200, usedPrev30: 100, volatility: 1, // used30>0 and no category set -> categoryOf() falls back to 'other'
};

function ApplyOneParHarness() {
  const { applyOnePar } = useApp();
  return <button onClick={() => applyOnePar(MED.id, 'floor')}>apply-one</button>;
}

function ApplyAllSuggestedHarness() {
  const { applyAllSuggested, state, respondConfirm } = useApp();
  // the bulk apply now asks first — answer the in-app confirm dialog the way ConfirmDialog's button would
  useEffect(() => { if (state.confirmDialog) respondConfirm(true); }, [state.confirmDialog, respondConfirm]);
  return <button onClick={applyAllSuggested}>apply-all</button>;
}

describe('applyOnePar — durable parAdjustments regression', () => {
  it('writes a parAdjustments record with the before/after par and the usage data that justified it', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyOneParHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    await user.click(await screen.findByText('apply-one'));

    await waitFor(() => expect(vi.mocked(addDoc).mock.calls.some((c) => (c[0] as { path?: string }).path === 'parAdjustments')).toBe(true));
    const call = vi.mocked(addDoc).mock.calls.find((c) => (c[0] as { path?: string }).path === 'parAdjustments')!;
    expect(call[1]).toMatchObject({
      medId: 'm1', medName: 'Paracetamol 500mg', category: 'other',
      beforeFloor: 100, beforeSub: 500,
      used30AtAdjust: 200, usedPrev30AtAdjust: 100,
      adjustedBy: 'ทดสอบ Admin',
    });
  });
});

function ApplyAllDeclineHarness() {
  const { applyAllSuggested, state, respondConfirm } = useApp();
  useEffect(() => { if (state.confirmDialog) respondConfirm(false); }, [state.confirmDialog, respondConfirm]);
  return <button onClick={applyAllSuggested}>apply-all-no</button>;
}

describe('applyAllSuggested — asks before rewriting every par', () => {
  it('writes nothing when the admin declines the confirmation', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyAllDeclineHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    const before = getLastBatchWrites().length;
    await user.click(await screen.findByText('apply-all-no'));
    await new Promise((r) => setTimeout(r, 50));
    expect(getLastBatchWrites().filter((w) => w.path.startsWith('parAdjustments/')).length).toBe(0);
    expect(getLastBatchWrites().length).toBe(before);
  });
});

describe('applyAllSuggested — a med with no substock', () => {
  it('is not rewritten when its shelf Max already matches, whatever its unused substock figure says', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyAllSuggestedHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const shelfOnly = { ...MED, id: 'm2', name: 'Syrup', noSubstock: true };
    const off = { ...shelfOnly, id: 'm3', name: 'Other syrup', parFloor: 1 };
    const cover = [4, 28] as const; // the app's defaults before settings arrive
    const max = suggestPar(shelfOnly as unknown as Med, ...cover)!.floor;
    fireCollection('meds', [{ ...shelfOnly, parFloor: max, parSub: 1 }, off]);
    await user.click(await screen.findByText('apply-all'));
    await waitFor(() => expect(getLastBatchWrites().some((w) => w.path === 'meds/m3')).toBe(true));
    expect(getLastBatchWrites().some((w) => w.path === 'meds/m2')).toBe(false);
  });
  it('leaves alone what the weekly update leaves alone (locked, on supplier hold), and applies a Min that differs on its own', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyAllSuggestedHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const s = suggestPar(MED as unknown as Med, 4, 28)!;
    fireCollection('meds', [{ ...MED, id: 'held', outOfStockSince: 1 }, { ...MED, id: 'locked', parLocked: true }, { ...MED, id: 'min', parFloor: s.floor, parSub: s.sub, floorMin: s.min + 1 }, { ...MED, id: 'same', parFloor: s.floor, parSub: s.sub, floorMin: s.min }]);
    await user.click(await screen.findByText('apply-all'));
    await waitFor(() => expect(getLastBatchWrites().some((w) => w.path === 'meds/min')).toBe(true));
    const w = getLastBatchWrites();
    expect(w.filter((x) => x.path.startsWith('meds/')).map((x) => x.path)).toEqual(['meds/min']);
    expect(w.find((x) => x.path === 'meds/min')).toMatchObject({ data: { floorMin: s.min, parFloor: s.floor, parSub: s.sub } });
    expect(w.find((x) => x.path.startsWith('parAdjustments/'))).toMatchObject({ data: { beforeMin: s.min + 1, afterMin: s.min } });
  });
});

describe('applyAllSuggested — Min goes with Max', () => {
  it('a new, lower Max does not keep an old Min that nearly touches it', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyAllSuggestedHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const sug = suggestPar(MED as unknown as Med, 4, 28)!;
    fireCollection('meds', [{ ...MED, parFloor: sug.floor * 3, floorMin: sug.floor - 1 }]);
    await user.click(await screen.findByText('apply-all'));
    await waitFor(() => expect(getLastBatchWrites().some((w) => w.path === 'meds/m1')).toBe(true));
    expect(getLastBatchWrites().find((w) => w.path === 'meds/m1')!.data).toMatchObject({ parFloor: sug.floor, floorMin: sug.min });
  });
});

describe('applyAllSuggested — durable parAdjustments regression', () => {
  it('writes one parAdjustments record per med it actually changes, in the same batch as the par update', async () => {
    const user = userEvent.setup();
    renderWithApp(<ApplyAllSuggestedHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);

    await user.click(await screen.findByText('apply-all'));

    await waitFor(() => expect(getLastBatchWrites().some((w) => w.path.startsWith('parAdjustments/'))).toBe(true));
    const writes = getLastBatchWrites();
    const medUpdate = writes.find((w) => w.kind === 'update' && w.path === 'meds/m1');
    expect(medUpdate?.data).toMatchObject({ parFloor: expect.any(Number), parSub: expect.any(Number) });

    const adjustmentWrite = writes.find((w) => w.kind === 'set' && w.path.startsWith('parAdjustments/'));
    expect(adjustmentWrite?.data).toMatchObject({
      medId: 'm1', medName: 'Paracetamol 500mg', category: 'other',
      beforeFloor: 100, beforeSub: 500,
      used30AtAdjust: 200, usedPrev30AtAdjust: 100,
    });
  });
});
