// Pulling a sheet down by its handle closes it (phones); a small pull springs back; the content area never triggers it.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BottomSheet } from './BottomSheet';

const pull = (el: Element, dy: number) => {
  fireEvent.touchStart(el, { touches: [{ clientY: 100 }] });
  fireEvent.touchMove(el, { touches: [{ clientY: 100 + dy }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientY: 100 + dy }] });
};
function open() {
  const onClose = vi.fn();
  render(<BottomSheet open onClose={onClose} title="รายละเอียด"><p>เนื้อหา</p></BottomSheet>);
  return { onClose, grab: document.querySelector('.sheet-grab')!, sheet: screen.getByRole('dialog') };
}

describe('BottomSheet — pull down to close', () => {
  it('a long pull closes it through onClose', () => {
    const { onClose, grab } = open();
    pull(grab, 180);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a slow short pull follows the finger, then springs back without closing', () => {
    vi.useFakeTimers();
    try {
      const { onClose, grab, sheet } = open();
      fireEvent.touchStart(grab, { touches: [{ clientY: 100 }] });
      fireEvent.touchMove(grab, { touches: [{ clientY: 160 }] });
      expect(sheet.style.transform).toBe('translateY(60px)');
      vi.advanceTimersByTime(500);
      fireEvent.touchEnd(grab, { changedTouches: [{ clientY: 160 }] });
      expect(onClose).not.toHaveBeenCalled();
      expect(sheet.style.transform).toBe('');
    } finally { vi.useRealTimers(); }
  });

  it('dragging inside the content does nothing (it scrolls)', () => {
    const { onClose } = open();
    pull(screen.getByText('เนื้อหา'), 300);
    expect(onClose).not.toHaveBeenCalled();
  });
});
