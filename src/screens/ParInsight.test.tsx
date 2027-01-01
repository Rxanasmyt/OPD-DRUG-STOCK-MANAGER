// "ทำไมได้เลขนี้" panel + Min/Max back-test tab: the pharmacist must see where each suggested number came
// from, and how current vs suggested settings would have fared against real dispensing history.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ParExplain } from './ParExplain';
import { ParBacktestTab } from './report/ParBacktestTab';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, fireDoc, seedCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { forecastsFor } from '../utils/parModel';

const DAY = 86400000;
const MED = (over: Record<string, unknown> = {}) => ({
  id: 'm1', code: 'MED-1', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true,
  parSub: 500, parFloor: 100, floorMin: 50, floor: 60, bin: 'A1', used30: 300, usedPrev30: 100, volatility: 1.1, ...over,
});

function ExplainHarness() {
  const { state } = useApp();
  const m = state.meds.find((x) => x.id === 'm1');
  return m ? <ParExplain med={m} /> : null;
}

describe('ParExplain', () => {
  it('says when the P90 × days figure was capped at 1.25 × the real busiest run (the shown numbers must add up)', async () => {
    renderWithApp(<ExplainHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    const hist = Array.from({ length: 20 }, (_, i) => 100 * (i + 1)); // busiest run: 100 a day
    fireCollection('meds', [MED({ used30: 60, usedPrev30: 0, demandDayP90: 300, demandP95ByWindow: hist })]);
    fireCollection('lots', []);
    const box = await screen.findByTestId('par-explain');
    expect(box).toHaveTextContent('จำกัดไม่เกิน 1.25 เท่าของยอดใช้จริง');
  });
  it('shows each step of the suggestion and the current-vs-suggested table', async () => {
    renderWithApp(<ExplainHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED()]);
    fireCollection('lots', []);
    const box = await screen.findByTestId('par-explain');
    expect(box).toHaveTextContent('1) ยอดใช้');
    const src = screen.getByTestId('par-sources');
    expect(src).toHaveTextContent('ตัดยอด HOSxP'); expect(src).toHaveTextContent('ข้อมูลยังไม่พอ'); expect(src).toHaveTextContent('มาจาก HOSxP');
    expect(box).toHaveTextContent('เดือนล่าสุด 300');
    expect(box).toHaveTextContent('ถ่วง 70%'); // 300 then 100 → blend wins over the average
    expect(box).toHaveTextContent('2) อัตราใช้ต่อวัน');
    expect(box).toHaveTextContent('5) Max');
    expect(box).toHaveTextContent('6) Min');
    expect(box).toHaveTextContent('เทียบกับที่ตั้งอยู่ตอนนี้');
  });

  it('with a forecast from the nightly model: rate, class, and one line each for Max, Min and par substock', async () => {
    renderWithApp(<ExplainHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireDoc('meta/settings', { parFloorCoverDays: 4, parSubCoverDays: 24 } as never);
    const forecast = forecastsFor([{ id: 'm1', price: 1, highAlert: false, hasSubstock: true, series: Array.from({ length: 60 }, (_, i) => 10 + (i % 5)) }], 24).get('m1')!;
    fireCollection('meds', [MED({ parForecast: forecast })]);
    fireCollection('lots', []);
    const box = await screen.findByTestId('par-explain');
    await waitFor(() => expect(box).toHaveTextContent('1) อัตราใช้'));
    expect(box).toHaveTextContent('ค่าสูงสุดของเฉลี่ย 10, 20 และ 40 วันทำการล่าสุด จากไฟล์ HOSxP 60 วันทำการ');
    expect(box).toHaveTextContent('2) กลุ่มตามมูลค่าที่ใช้กลุ่ม A'); expect(box).toHaveTextContent('ยอดใช้ 4 วันทำการในช่วงที่ใช้หนัก ' + Math.ceil(forecast.max[3]!));
    expect(box).toHaveTextContent('พอใช้ 2 วันทำการในช่วงที่ใช้หนัก'); expect(box).toHaveTextContent('5) par substock'); expect(box).toHaveTextContent('25% มาจากรอบที่หนักจริงของยาตัวนี้');
    expect(box).not.toHaveTextContent('เปอร์เซ็นไทล์'); expect(box).not.toHaveTextContent('6)');
  });

  it('says plainly when there are no usage statistics (no suggestion is made)', async () => {
    renderWithApp(<ExplainHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED({ used30: 0, usedPrev30: 0 })]);
    fireCollection('lots', []);
    expect(await screen.findByText(/ไม่แนะนำ par/)).toBeInTheDocument();
  });

  it('explains that the monthly figure is the 2-month average after a quiet month', async () => {
    renderWithApp(<ExplainHarness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED({ used30: 100, usedPrev30: 400 })]);
    fireCollection('lots', []);
    expect(await screen.findByText(/ใช้ค่าเฉลี่ยสองเดือน/)).toBeInTheDocument();
  });
});

describe('ParBacktestTab', () => {
  it('replays real history: a far-too-small Max is flagged "ขาดบ่อย" and shows stockout days', async () => {
    const user = userEvent.setup();
    renderWithApp(<ParBacktestTab />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED({ parFloor: 15, floorMin: 8 })]);
    fireCollection('lots', []);
    // steady ~12/day on EVERY calendar day of the last 150 days (weekends included — attached on Monday as one file in real life)
    const now = Date.now();
    const rows: Record<string, unknown>[] = [];
    for (let i = 1; i <= 150; i++) rows.push({ type: 'reconcile_hosxp', medId: 'm1', name: 'Paracetamol 500mg', qty: -12, unit: 'เม็ด', ts: now - i * DAY });
    seedCollection('txs', rows);

    await user.click(screen.getByRole('button', { name: 'รันการทดสอบ' }));
    expect(await screen.findByText('Paracetamol 500mg')).toBeInTheDocument();
    // two matches: the always-present filter chip AND this med's verdict badge. (It used to pass on the chip alone: the weekend rows of this every-calendar-day
    // history were thrown away, so a Max of 15 looked sufficient. Demand is now counted per refill interval — Friday carries 12 × 3 = 36 — so the badge is real.)
    expect(screen.getAllByText('ขาดบ่อย')).toHaveLength(2);
    expect(screen.getByText(/ตั้งอยู่ Max 15 \/ Min 8/)).toBeInTheDocument();
    expect(screen.getByText(/แนะนำ Max/)).toBeInTheDocument();
  });

  it('says so when there is not enough history to test', async () => {
    const user = userEvent.setup();
    renderWithApp(<ParBacktestTab />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED()]);
    fireCollection('lots', []);
    seedCollection('txs', []);
    await user.click(screen.getByRole('button', { name: 'รันการทดสอบ' }));
    expect(await screen.findByText('ข้อมูลไม่พอทดสอบ')).toBeInTheDocument();
  });
});
