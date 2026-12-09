import { describe, it, expect, vi, afterEach } from 'vitest';
import { printPickListSheet, type PickListRow } from './print';

afterEach(() => vi.restoreAllMocks());
const capture = () => { let html = ''; vi.spyOn(window, 'open').mockReturnValue({ document: { open: () => {}, write: (c: string) => { html += c; }, close: () => {} } } as unknown as Window); return () => html; };
const ROWS: PickListRow[] = [{ bin: 'A', name: 'X', qty: 5, unit: 'เม็ด', par: 10, curBalance: 5, whCode: '1' }];

describe('printPickListSheet — approveCol', () => {
  it('adds an empty "อนุมัติ" column only when asked, and the round line is the subheading', () => {
    const get = capture();
    printPickListSheet(ROWS, 'h', 'รอบที่ 1 วันที่ 1 ธ.ค. 2569', undefined, {}, undefined, [], { approveCol: true });
    expect(get()).toContain('<th class="approve">อนุมัติ</th>');
    expect(get()).toContain('<td class="approve"></td>');
    expect(get()).toContain('รอบที่ 1 วันที่ 1 ธ.ค. 2569');
    const get2 = capture();
    printPickListSheet(ROWS, 'h', 's');
    expect(get2()).not.toContain('class="approve"');
  });
});
