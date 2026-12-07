import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { useApp } from '../store/AppContext';
import { StockSnapshot } from './StockSnapshot';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Atorvastatin 40 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 5000, parFloor: 1700, floorMin: 900, floor: 330, bin: 'I1', binSub: 'A2-3', packSize: 30, used30: 0, usedPrev30: 0, volatility: 0,
};
const LOT = { id: 'l1', medId: 'm1', code: 'LOT-MED0001-AAAAAA', lotNo: 'A', qty: 120, exp: Date.now() + 300 * 86400000 };

function Harness({ mode, qty, med = 'm1' }: { mode: 'transfer' | 'receive'; qty: number; med?: string }) {
  const { state } = useApp();
  const m = state.meds.find((x) => x.id === med);
  return m ? <StockSnapshot med={m} mode={mode} qty={qty} /> : null;
}
async function setup(ui: JSX.Element, meds: Record<string, unknown>[] = [MED], lots: Record<string, unknown>[] = [LOT]) {
  renderWithApp(ui);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds);
  await waitFor(() => expect(hasListener('lots')).toBe(true));
  fireCollection('lots', lots);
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
