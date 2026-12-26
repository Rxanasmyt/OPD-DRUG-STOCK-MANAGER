// The "par อัตโนมัติจากสถิติการใช้" card used to say only "average rate × days × volatility" — it must name every rule parBreakdown() applies.
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import SettingsScreen from './SettingsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { HISTORY_MIN_CAP } from '../store/selectors';
import { CAP_CYCLE, CAP_SHELF } from '../utils/parModel';

describe('Settings — par rules card', () => {
  it('names what sets Max, Min and the substock, the classes, the learning and the caps', async () => {
    renderWithApp(<SettingsScreen />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []); fireCollection('lots', []);
    const box = await screen.findByTestId('par-auto-rules');
    for (const t of ['ช่วงที่ใช้หนัก', 'เฉลี่ย 10, 20 และ 40 วันทำการล่าสุด', 'ไม่เกิน ' + Math.round(HISTORY_MIN_CAP * 100) + '% ของ Max', 'ทั้งรอบ', 'เผื่อตามมูลค่า', 'เรียนรู้จากที่พลาด', 'ไม่เกิน ' + CAP_SHELF + ' เท่า', CAP_CYCLE + ' เท่า (substock)', 'ยังไม่ถึง 20 วันทำการ']) expect(box).toHaveTextContent(t);
    expect(box).not.toHaveTextContent('อัตราจ่ายเฉลี่ย/วัน (30 วันล่าสุด) × จำนวนวันที่ต้องสำรอง แล้วปรับเพิ่มตามความผันผวนของแต่ละรายการ');
  });
});
