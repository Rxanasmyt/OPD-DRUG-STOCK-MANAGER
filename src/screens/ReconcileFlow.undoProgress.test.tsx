// Undoing a 150-row HOSxP import runs one transaction per drug (about a minute). It used to show only a faded button, so the
// person could close the app mid-way; the result card now shows the same progress bar as the import itself.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReconcileResultCard, ReconcileStatusCard } from './ReconcileFlow';
import type { ReconcileResult } from '../types';

const res = { at: 1, from: '2026-12-09', to: '2026-12-11', fileName: 'x.csv', applied: 151, alreadyDone: 0, zeroQty: 0, skipped: [], clamped: [], entries: [{ medId: 'm1', name: 'A', txId: 't', deducted: 5, reported: 5, unit: 'เม็ด' }], undone: false } as unknown as ReconcileResult;

describe('ReconcileResultCard — undo progress', () => {
  it('shows "กำลังย้อน n/N · อย่าปิดหน้านี้" while the undo runs', () => {
    render(<ReconcileResultCard result={res} busy progress={{ done: 40, total: 151 }} onUndo={() => {}} onDismiss={() => {}} />);
    expect(screen.getByTestId('reconcile-progress')).toHaveTextContent('กำลังย้อนการตัดยอด — ย้อนแล้ว 40/151 รายการ · อย่าปิดหน้านี้');
  });
  it('a run that stopped is not called finished, and does not send anybody on to the next job', () => {
    render(<ReconcileResultCard result={{ ...res, applied: 61, units: { rows: 201, file: 900, cut: 300, already: 0, left: 0 }, todo: { rows: 140, units: 600 } }} busy={false} progress={null} onUndo={() => {}} onDismiss={() => {}} next={<b>เติมหน้างาน</b>} />);
    const card = screen.getByTestId('reconcile-result');
    expect(card).toHaveTextContent('ยังตัดไม่ครบ — เหลืออีก 140 รายการ');
    expect(card).not.toHaveTextContent('ตัดยอดเสร็จแล้ว'); expect(card).not.toHaveTextContent('เติมหน้างาน'); expect(card).not.toHaveTextContent('ไม่ลงตัว');
    expect(screen.queryByRole('button', { name: 'ปิดสรุปผล' })).toBeNull(); // closing it would lose what undo needs
  });
  it('no bar when idle', () => {
    render(<ReconcileResultCard result={res} busy={false} progress={null} onUndo={() => {}} onDismiss={() => {}} />);
    expect(screen.queryByTestId('reconcile-progress')).toBeNull();
  });
});

import { txReasonLabel, REVERSAL_PREFIX } from '../utils/returnReasons';
describe('txReasonLabel', () => {
  it('a cancelled refill/count no longer reads "ยกเลิกรายการคืน"; a cancelled return still does', () => {
    expect(txReasonLabel({ type: 'count', reason: REVERSAL_PREFIX })).toBe('↩ ยกเลิกรายการ');
    expect(txReasonLabel({ type: 'count', reason: REVERSAL_PREFIX + 'นับสต็อกหน้างานประจำรอบ' })).toBe('↩ ยกเลิกรายการ · นับสต็อกหน้างานประจำรอบ');
    expect(txReasonLabel({ type: 'return', reason: REVERSAL_PREFIX + 'แพ้ยา' })).toBe(REVERSAL_PREFIX + 'แพ้ยา');
    expect(txReasonLabel({ type: 'count', reason: 'นับสต็อกหน้างานประจำรอบ' })).toBe('นับสต็อกหน้างานประจำรอบ');
  });
});

describe('while a file is being deducted', () => {
  it('the card says so, and does not look finished', () => {
    render(<ReconcileStatusCard needDecision={0} ready cutting onGoFix={() => {}} date="ของเมื่อวาน" warnings={[]}>สรุป</ReconcileStatusCard>);
    expect(screen.getByText('กำลังตัดยอด — รอสักครู่')).toBeInTheDocument();
    expect(screen.queryByText('พร้อมตัดยอด')).not.toBeInTheDocument();
  });
});
