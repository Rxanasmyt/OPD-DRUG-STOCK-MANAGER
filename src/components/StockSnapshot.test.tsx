import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { screen, waitFor, act, fireEvent } from '@testing-library/react';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { useApp } from '../store/AppContext';
import { StockSnapshot } from './StockSnapshot';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Atorvastatin 40 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 5000, parFloor: 1700, floorMin: 900, floor: 330, bin: 'I1', binSub: 'A2-3', packSize: 30, used30: 0, usedPrev30: 0, volatility: 0,
};
const LOT = { id: 'l1', medId: 'm1', code: 'LOT-MED0001-AAAAAA', lotNo: 'A', qty: 120, exp: Date.now() + 300 * 86400000 };

function Harness({ mode, qty, med = 'm1', countLoc }: { mode: 'transfer' | 'receive' | 'count'; qty: number | null; med?: string; countLoc?: 'floor' | 'sub' }) {
  const { state } = useApp();
  const m = state.meds.find((x) => x.id === med);
  return m ? <StockSnapshot med={m} mode={mode} qty={qty} {...(countLoc ? { countLoc } : {})} /> : null;
}
async function setup(ui: JSX.Element, meds: Record<string, unknown>[] = [MED], lots: Record<string, unknown>[] = [LOT]) {
  renderWithApp(ui);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => fireCollection('meds', meds));
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  act(() => fireCollection('lots', lots)); // the figures are read right after: they must be on the screen, however busy the machine
  return screen.findByTestId('stock-snapshot');
}

describe('StockSnapshot', () => {
  it('shows the shelf and substock on hand, against Min/Max and par, with the shortfall in boxes', async () => {
    const snap = await setup(<Harness mode="transfer" qty={0} />);
    const floor = snap.querySelector('[data-testid=snap-floor]')!.textContent!;
    expect(floor).toContain('ชั้น I1');
    expect(floor).toContain('330');
    expect(floor).toContain('Min 900');
    expect(floor).toContain('Max 1,700');
    expect(floor).toContain('ต่ำกว่า Min');
    expect(floor).toContain('ต้องเติม 1,370 เม็ด (45 กล่อง + 20 เม็ด)'); // Max − shelf, in the boxes it is picked in
    const sub = snap.querySelector('[data-testid=snap-sub]')!.textContent!;
    expect(sub).toContain('120');
    expect(sub).toContain('par 5,000');
    expect(sub).toContain('ควรเบิกเพิ่ม 4,880 เม็ด'); // par − substock
  });
  it('previews the result of the quantity being typed (transfer moves substock → shelf)', async () => {
    const snap = await setup(<Harness mode="transfer" qty={90} />);
    expect(snap.querySelector('[data-testid=snap-floor]')!.textContent).toContain('330 → 420');
    expect(snap.querySelector('[data-testid=snap-sub]')!.textContent).toContain('120 → 30');
  });
  it('a receive adds to substock and leaves the shelf alone', async () => {
    const snap = await setup(<Harness mode="receive" qty={300} />);
    expect(snap.querySelector('[data-testid=snap-sub]')!.textContent).toContain('120 → 420');
    expect(snap.querySelector('[data-testid=snap-floor]')!.textContent).not.toContain('→');
  });
  it('a med with no substock stage shows only the shelf, and a receive lands on it', async () => {
    const snap = await setup(<Harness mode="receive" qty={100} />, [{ ...MED, noSubstock: true }], []);
    expect(snap.querySelector('[data-testid=snap-sub]')).toBeNull();
    expect(snap.querySelector('[data-testid=snap-floor]')!.textContent).toContain('330 → 430');
  });
});

describe('StockSnapshot — misleading states', () => {
  it('never shows green for a level that has no Max / par configured', async () => {
    const snap = await setup(<Harness mode="transfer" qty={0} />, [{ ...MED, parFloor: 0, floorMin: undefined, parSub: 0 }]);
    const floorCard = snap.querySelector('[data-testid=snap-floor]') as HTMLElement;
    expect(floorCard.textContent).toContain('ยังไม่ได้ตั้ง Max');
    expect(floorCard.style.borderLeft).not.toContain('var(--green)');
    expect((snap.querySelector('[data-testid=snap-sub]') as HTMLElement).style.borderLeft).not.toContain('var(--green)');
  });
  it('shows substock that is stranded on a med flagged "no substock", with a warning, instead of hiding it', async () => {
    const snap = await setup(<Harness mode="receive" qty={100} />, [{ ...MED, noSubstock: true }]);
    const sub = snap.querySelector('[data-testid=snap-sub]')!.textContent!;
    expect(sub).toContain('120');
    expect(sub).toContain('ไม่มี substock');
    expect(sub).not.toContain('→'); // a receive for a no-substock med lands on the shelf, not on that stranded stock
    expect(snap.querySelector('[data-testid=snap-floor]')!.textContent).toContain('330 → 430');
  });
});

describe('StockSnapshot — animated fill', () => {
  const num = (snap: HTMLElement, id: string) => snap.querySelector(`[data-testid=${id}] .snap-num`)!.textContent;
  it('counts the shelf UP to the result and substock DOWN, with a +/− chip and a "หลังเติม" label', async () => {
    const snap = await setup(<Harness mode="transfer" qty={90} />);
    await waitFor(() => expect(num(snap, 'snap-floor')).toBe('420'));
    await waitFor(() => expect(num(snap, 'snap-sub')).toBe('30'));
    const floor = snap.querySelector('[data-testid=snap-floor]') as HTMLElement;
    const sub = snap.querySelector('[data-testid=snap-sub]') as HTMLElement;
    expect(floor.querySelector('.snap-delta')!.textContent).toBe('+90');
    expect(sub.querySelector('.snap-delta')!.textContent).toBe('−90');
    expect(floor.textContent).toContain('หลังเติม');
    expect(floor.dataset.value).toBe('420');
    expect(sub.dataset.value).toBe('30');
  });
  it('shows no chip and no "หลัง…" label while nothing is typed', async () => {
    const snap = await setup(<Harness mode="transfer" qty={0} />);
    expect(snap.querySelector('.snap-delta')).toBeNull();
    expect(snap.textContent).not.toContain('หลังเติม');
    expect(num(snap, 'snap-floor')).toBe('330');
  });
  it('colours the shelf by the RESULT — reaching Max turns it green, and the sentence stops asking for more', async () => {
    const snap = await setup(<Harness mode="transfer" qty={1370} />, [MED], [{ ...LOT, qty: 5000 }]);
    const floor = snap.querySelector('[data-testid=snap-floor]') as HTMLElement;
    expect(floor.style.borderLeft).toContain('var(--green)');
    expect(floor.textContent).toContain('✓ ถึง Max แล้ว');
  });
  it('a partial fill says what is STILL missing after it', async () => {
    const snap = await setup(<Harness mode="transfer" qty={90} />);
    expect(snap.querySelector('[data-testid=snap-floor]')!.textContent).toContain('ยังต้องเติมอีก 1,280');
  });
  it('a receive counts substock up and leaves the shelf alone', async () => {
    const snap = await setup(<Harness mode="receive" qty={300} />);
    await waitFor(() => expect(num(snap, 'snap-sub')).toBe('420'));
    expect(snap.querySelector('[data-testid=snap-sub] .snap-delta')!.textContent).toBe('+300');
    expect(snap.querySelector('[data-testid=snap-floor] .snap-delta')).toBeNull();
  });
  it('count mode shows the counted number and the difference from the system, on the side that was counted', async () => {
    const snap = await setup(<Harness mode="count" qty={300} countLoc="floor" />);
    await waitFor(() => expect(num(snap, 'snap-floor')).toBe('300'));
    expect(snap.querySelector('[data-testid=snap-floor] .snap-delta')!.textContent).toBe('−30');
    expect(snap.textContent).toContain('หลังนับ');
    expect(snap.querySelector('[data-testid=snap-sub] .snap-delta')).toBeNull();
  });
  it('count mode with nothing typed yet (null) shows the system numbers untouched', async () => {
    const snap = await setup(<Harness mode="count" qty={null} />);
    expect(snap.querySelector('.snap-delta')).toBeNull();
    expect(num(snap, 'snap-floor')).toBe('330');
  });
  it('never animates a change of the real stock — new data just shows the new number', async () => {
    const snap = await setup(<Harness mode="transfer" qty={0} />);
    expect(num(snap, 'snap-floor')).toBe('330');
    await act(async () => { fireCollection('meds', [{ ...MED, floor: 500 }]); });
    // immediately (same tick), not counted up from 330
    expect(num(snap, 'snap-floor')).toBe('500');
  });
});

function Stepper() {
  const [n, setN] = useState(0);
  return <><button onClick={() => setN((v) => v + 90)}>plus</button><Harness mode="transfer" qty={n} /></>;
}
describe('StockSnapshot — pressing + (quantity changes after mount)', () => {
  const num = () => document.querySelector('[data-testid=snap-floor] .snap-num')!.textContent;
  it('animates to the result and ends exactly on it', async () => {
    renderWithApp(<Stepper />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await waitFor(() => expect(hasListener('lots')).toBe(true));
    fireCollection('lots', [LOT]);
    await screen.findByTestId('stock-snapshot');
    fireEvent.click(screen.getByText('plus'));
    fireEvent.click(screen.getByText('plus'));
    await waitFor(() => expect(num()).toBe('510'), { timeout: 15000 });
    expect(document.querySelector('[data-testid=snap-floor] .snap-delta')!.textContent).toBe('+180');
  });
  it('under prefers-reduced-motion the number jumps at once', async () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    try {
      renderWithApp(<Stepper />);
      await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
      await waitFor(() => expect(hasListener('meds')).toBe(true));
      fireCollection('meds', [MED]);
      await waitFor(() => expect(hasListener('lots')).toBe(true));
      fireCollection('lots', [LOT]);
      await screen.findByTestId('stock-snapshot');
      await act(async () => { fireEvent.click(screen.getByText('plus')); });
      expect(num()).toBe('420');
    } finally { window.matchMedia = orig; }
  });
});
