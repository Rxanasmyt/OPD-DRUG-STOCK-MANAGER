import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FilterRow } from './FilterRow';

describe('FilterRow', () => {
  it('folds the options behind one button and says so to a screen reader', () => {
    render(<FilterRow search={<input />} active={[]}><button>ตามชั้นวาง</button></FilterRow>);
    const btn = screen.getByTestId('filter-toggle');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn.getAttribute('aria-controls')).toBe(screen.getByTestId('filter-panel').id);
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByTestId('filter-tags')).toBeNull();
  });

  it('keeps every filter that is on visible while folded, each removable by itself', () => {
    const a = vi.fn(); const b = vi.fn();
    render(<FilterRow search={<input />} active={[{ label: 'ตามชั้นวาง', clear: a }, { label: 'ยาต้านจุลชีพ', clear: b }]}><i /></FilterRow>);
    expect(screen.getByTestId('filter-toggle')).toHaveAccessibleName('เรียงและกรองรายการ — ใช้อยู่ 2 อย่าง');
    fireEvent.click(screen.getByRole('button', { name: 'เอาตัวกรองออก: ยาต้านจุลชีพ' }));
    expect(b).toHaveBeenCalledOnce();
    expect(a).not.toHaveBeenCalled();
  });
});
