// Real bug (live home screen, 390 px phone): "▲ ต้องเติม 40 Amphule (2 ml.) (40 Amphule (2 ml.) (ไม่ครบ 1 กล่อง — กล่องละ 50))" — the amount and unit
// were printed twice when less than one box was needed, and the no-wrap pill ran off the screen (clipped).
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { DeficitBadge, boxBreakdown } from './Qty';

describe('DeficitBadge / boxBreakdown — less than one box', () => {
  it('says the amount once, then that it is under one box', () => {
    const { container } = render(<DeficitBadge amount={40} unit="Amphule (2 ml.)" packSize={50} />);
    expect(container.textContent).toBe('▲ ต้องเติม 40 Amphule (2 ml.) (ไม่ครบ 1 กล่อง — กล่องละ 50)');
  });
  it('whole boxes unchanged', () => {
    expect(boxBreakdown(120, 50, 'เม็ด')).toBe('2 กล่อง + 20 เม็ด');
  });
  it('the pill may wrap instead of running off a narrow screen', () => {
    const { container } = render(<DeficitBadge amount={40} unit="Amphule (2 ml.)" packSize={50} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.whiteSpace).not.toBe('nowrap');
    expect(el.style.maxWidth).toBe('100%');
  });
});
