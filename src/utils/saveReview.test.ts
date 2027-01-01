import { describe, expect, it } from 'vitest';
import type { Med, RecvItem } from '../types';
import { receiveReview } from './saveReview';

const med = (id: string) => ({ id, name: 'ยา ' + id, unit: 'เม็ด', packSize: 100, floor: 10, parFloor: 200, parSub: 1000 }) as unknown as Med;
const line = (medId: string, x: Partial<RecvItem>) => ({ medId, name: 'ยา ' + medId, unit: 'เม็ด', qty: 0, ...x }) as RecvItem;
const ask = (...items: RecvItem[]) => receiveReview(items, [med('a'), med('b')], () => 500);

describe('the question before a receipt says whether the balance grows', () => {
  it('a slip of goods received earlier is written down, not received again', () => {
    const r = ask(line('a', { settle: 2000 }), line('b', { settle: 300 }));
    expect(r.title).toBe('ลงรับ 2 รายการ ยอดไม่เพิ่ม ถูกต้องไหม?'); expect(r.yes).toBe('ยืนยันลงรับ 2 รายการ');
    expect(r.items!.map((i) => i.text)).toEqual(['รับล่วงหน้าแล้ว 2,000 เม็ด ไม่บวกซ้ำ', 'รับล่วงหน้าแล้ว 300 เม็ด ไม่บวกซ้ำ']);
  });
  it('one drug that was counted already stays as it is', () => {
    const r = ask(line('a', { qty: 200, counted: true }));
    expect(r.title).toBe('ลงรับโดยยอดไม่เพิ่ม ถูกต้องไหม?'); expect(r.moves![0]).toMatchObject({ from: 500, to: 500, by: 0 });
  });
  it('goods that are partly new are received, and what came earlier is named', () => {
    const one = ask(line('a', { qty: 200, settle: 100 }));
    expect(one.title).toBe('รับยาเข้า substock ถูกต้องไหม?'); expect(one.facts).toContainEqual(['รับล่วงหน้าแล้ว', '100 เม็ด ไม่บวกซ้ำ']);
    const two = ask(line('a', { qty: 200, settle: 100 }), line('b', { settle: 300 }));
    expect(two.title).toBe('รับยาเข้า 2 รายการ ถูกต้องไหม?'); expect(two.items![0]!.text).toContain('(รับล่วงหน้าแล้ว 100)');
  });
});
