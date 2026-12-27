import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import { AutoParCard } from './AutoParCard';
import { renderWithApp } from '../test-utils/renderWithApp';
import { useApp } from '../store/AppContext';
import { signInAs, fireCollection, fireDoc, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';

const AT = Date.parse('2026-12-28T00:30:00+07:00');
const med = (o: object) => ({ name: 'ยา ก', code: 'M1', unit: 'เม็ด', dosageForm: 'tab', price: 1, had: false, active: true, parSub: 300, parFloor: 60, floor: 10, bin: 'A1', used30: 1, usedPrev30: 1, volatility: 1, lastCountTs: 0, ...o });
async function open(role: 'admin' | 'tech', settings: object, meds: object[] = [{ id: 'm1', ...med({}) }]) {
  renderWithApp(<AutoParCard />);
  await signInAs('u1', { role, name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', meds as never); fireDoc('meta/settings', settings as never);
  return screen.findByTestId('auto-par');
}

describe('AutoParCard', () => {
  it('is on by default, and an admin can switch it off', async () => {
    const card = await open('admin', {});
    expect(card).toHaveTextContent('เปิดอยู่'); expect(card).toHaveTextContent('รอบแรกคืนนี้');
    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(vi.mocked(setDoc).mock.calls.some((c) => (c[1] as { autoPar?: boolean }).autoPar === false)).toBe(true));
  });
  it('shows what the last run changed, drug by drug', async () => {
    seedCollection('parAdjustments', [
      { id: 'r1', medId: 'm1', medName: 'ยา ก', category: 'c', beforeFloor: 50, afterFloor: 60, beforeMin: 30, afterMin: 40, beforeSub: 300, afterSub: 300, used30AtAdjust: 1, usedPrev30AtAdjust: 1, adjustedAt: AT, adjustedBy: 'ระบบอัตโนมัติ' },
      { id: 'r2', medId: 'm2', medName: 'ยา ข คนปรับเอง', category: 'c', beforeFloor: 1, afterFloor: 2, beforeSub: 3, afterSub: 4, used30AtAdjust: 1, usedPrev30AtAdjust: 1, adjustedAt: AT + 5, adjustedBy: 'คน' },
    ] as never);
    const card = await open('tech', { autoParLast: { at: AT, changed: 1, up: 1, down: 0, limited: 0 } });
    expect(card).toHaveTextContent('1 รายการ (เพิ่ม 1 · ลด 0)');
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(screen.getByText('ดูรายการที่ปรับ'));
    const rows = await screen.findByTestId('auto-par-rows');
    expect(rows).toHaveTextContent('Min 30 → 40'); expect(rows).toHaveTextContent('Max 50 → 60');
    expect(rows).not.toHaveTextContent('par substock'); expect(rows).not.toHaveTextContent('ยา ข');
  });
  it('tells how the model did on the last weeks, and what to look at when the shelf figure is poor', async () => {
    const m = (ok: number) => ({ parModel: { days: 58, drugs: 3, k: [1, 1, 1, 1.2], check: { shelf: { n: 200, ok }, sub: { n: 300, ok: 267 } }, at: AT } });
    const card = await open('tech', m(194));
    expect(screen.getByTestId('par-check')).toHaveTextContent('Max ชั้นพอใช้ 97% · par substock พอใช้ทั้งรอบ 89% (เรียนจากไฟล์ HOSxP 58 วันทำการ)'); expect(card).not.toHaveTextContent('ต่ำกว่า 90%');
    fireDoc('meta/settings', m(150) as never); await waitFor(() => expect(card).toHaveTextContent('ต่ำกว่า 90%'));
    fireDoc('meta/settings', { parModel: 'x' } as never); await waitFor(() => expect(screen.queryByTestId('par-check')).toBeNull());
  });
  it('leads to the weeks before', async () => {
    const At = () => { const { state } = useApp(); return <i data-testid="at">{state.screen + ' ' + state.reportTab}</i>; };
    renderWithApp(<><AutoParCard /><At /></>); await signInAs('u1', { role: 'tech', name: 'ทดสอบ', username: 'test' }); await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireDoc('meta/settings', { parModel: { days: 58, drugs: 3, k: [1, 1, 1, 1], check: { shelf: { n: 200, ok: 194 }, sub: { n: 0, ok: 0 } }, at: AT } } as never);
    fireEvent.click(await screen.findByRole('button', { name: 'ดูผลรายสัปดาห์ ›' }));
    expect(screen.getByTestId('at')).toHaveTextContent('report parsim');
  });
  it('says why it held back, and which drugs are locked', async () => {
    const card = await open('admin', { autoParLast: { at: AT, changed: 0, up: 0, down: 0, limited: 0, problem: 'ยังไม่ได้ตัดยอด HOSxP 5 จาก 10 วันทำการล่าสุด' } }, [{ id: 'm1', ...med({ parLocked: true }) }]);
    expect(card).toHaveTextContent('สัปดาห์นี้ยังไม่ปรับ: ยังไม่ได้ตัดยอด HOSxP 5 จาก 10 วันทำการล่าสุด');
    expect(card).toHaveTextContent('ล็อกไว้ 1 รายการ: ยา ก');
  });
});
