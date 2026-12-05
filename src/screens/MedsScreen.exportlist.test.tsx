// "⬇️ CSV" on จัดการรายการยา downloads the formulary (identity columns only — no stock/price/par), inactive meds flagged, so it can be checked against a requisition sheet.
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
vi.mock('../utils/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/csv')>();
  return { ...actual, downloadCsv: vi.fn(async () => 'saved' as const) };
});
import { downloadCsv } from '../utils/csv';
import MedsScreen from './MedsScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { medListRows, MED_LIST_HEADER } from '../utils/medListCsv';
import type { Med } from '../types';

const base = { unit: 'เม็ด', dosageForm: 'เม็ด', price: 12.5, had: false, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 1 };
const A = { ...base, id: 'm1', code: 'MED-0001', name: 'Zolpidem 10 mg', active: true, whCode: '1100999', reqCategory: 'tab' };
const B = { ...base, id: 'm2', code: 'MED-0002', name: 'Acyclovir 400 mg', active: false };

describe('medListRows', () => {
  it('sorts by name, flags inactive, and never includes stock, price or par', () => {
    const rows = medListRows([A, B] as unknown as Med[]);
    expect(rows[0]![1]).toBe('Acyclovir 400 mg');
    expect(rows[0]![6]).toBe('ปิดใช้งาน');
    expect(rows[1]).toEqual(['MED-0001', 'Zolpidem 10 mg', 'เม็ด', 'เม็ด', 'เม็ด', '1100999', 'ใช้งาน', 'A1']);
    expect(MED_LIST_HEADER).toHaveLength(8);
    expect(JSON.stringify(rows)).not.toContain('12.5');
  });
});

describe('MedsScreen — export the med list', () => {
  it('the ⬇️ CSV button downloads every med (active and inactive)', async () => {
    const user = userEvent.setup();
    renderWithApp(<MedsScreen />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [A, B]);
    fireCollection('lots', []);
    await user.click(await screen.findByTestId('export-med-list'));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    const [rows, filename] = vi.mocked(downloadCsv).mock.calls[0]!;
    expect(rows).toHaveLength(3); // header + 2 meds
    expect(String(filename)).toMatch(/^รายชื่อยาในแอป_\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
