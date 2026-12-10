// The "par อัตโนมัติจากสถิติการใช้" card used to say only "average rate × days × volatility" — it must name every rule parBreakdown() applies.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import SettingsScreen from './SettingsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { P90_HISTORY_CAP, HISTORY_MIN_CAP } from '../store/selectors';

describe('Settings — par rules card', () => {
  it('lists the recent rate, real-history P95, daily P90 (with its cap), Min rules and the substock cycle floor', async () => {
    renderWithApp(<SettingsScreen />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []); fireCollection('lots', []);
    const box = await screen.findByTestId('par-auto-rules');
    expect(box).toHaveTextContent('10 วันทำการล่าสุด');
    expect(box).toHaveTextContent('ช่วงที่หนักที่สุด');
    expect(box).toHaveTextContent('เปอร์เซ็นไทล์ 90');
    expect(box).toHaveTextContent('ไม่เกิน ' + P90_HISTORY_CAP + ' เท่า');
    expect(box).toHaveTextContent('ไม่เกิน ' + Math.round(HISTORY_MIN_CAP * 100) + '% ของ Max');
    expect(box).toHaveTextContent('ทั้งรอบ');
    expect(box).not.toHaveTextContent('อัตราจ่ายเฉลี่ย/วัน (30 วันล่าสุด) × จำนวนวันที่ต้องสำรอง แล้วปรับเพิ่มตามความผันผวนของแต่ละรายการ');
  });
});
