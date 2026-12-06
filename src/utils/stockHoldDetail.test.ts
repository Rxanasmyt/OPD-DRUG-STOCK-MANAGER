import { describe, it, expect } from 'vitest';
import { stockHoldDetail } from './format';
import { holdLine } from '../components/StockHoldBanner';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 6, 5, 0, 0); // 6 ธ.ค. 2569, 12:00 Bangkok

describe('stockHoldDetail / holdLine', () => {
  it('drops a reason that is only dashes/blank instead of printing "- ·"', () => {
    expect(stockHoldDetail({ outOfStockReason: '-' }, NOW).reason).toBe('');
    expect(stockHoldDetail({ outOfStockReason: '  — ' }, NOW).reason).toBe('');
    expect(stockHoldDetail({ outOfStockReason: ' บริษัทไม่ผลิต ' }, NOW).reason).toBe('บริษัทไม่ผลิต');
    expect(holdLine({ outOfStockReason: '-', outOfStockSince: NOW - 40 * DAY }).startsWith('-')).toBe(false);
  });
  it('flags an expected-back date that has already passed, but not today or the future', () => {
    expect(stockHoldDetail({ outOfStockExpectedReturn: NOW - 41 * DAY }, NOW).overdue).toBe(true);
    expect(stockHoldDetail({ outOfStockExpectedReturn: NOW - 2 * 3600000 }, NOW).overdue).toBe(false); // earlier today
    expect(stockHoldDetail({ outOfStockExpectedReturn: NOW + 3 * DAY }, NOW).overdue).toBe(false);
    expect(stockHoldDetail({}, NOW).overdue).toBe(false);
  });
  it('joins only the parts that exist', () => {
    const line = holdLine({ outOfStockReason: 'บริษัทไม่ผลิต', outOfStockSince: Date.now() - DAY, outOfStockExpectedReturn: Date.now() - 5 * DAY });
    expect(line).toContain('บริษัทไม่ผลิต · ขาดตั้งแต่ ');
    expect(line).toContain('(เลยกำหนดแล้ว)');
  });
});
