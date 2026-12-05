// "กดแก้ไขข้อมูลแล้วไม่มีหน้าต่างขึ้น" (จัดการรายการยา, phone): the screen wrapper .work-screen is position:relative, so the sheet's `position:absolute; inset:0`
// backdrop was sized to the screen's whole scroll height and the sheet sat thousands of px below the viewport. The sheet is now mounted directly under .app-shell.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BottomSheet } from './BottomSheet';

describe('BottomSheet — mounts under .app-shell, not inside a position:relative screen wrapper', () => {
  it('renders the dialog as a child of .app-shell even when opened from deep inside a relative container', () => {
    const { container } = render(
      <div className="app-shell">
        <div className="work-screen" style={{ position: 'relative' }}>
          <div data-testid="origin"><BottomSheet open onClose={() => {}} title="แก้ไขข้อมูล: x">เนื้อหา</BottomSheet></div>
        </div>
      </div>,
    );
    const dialog = screen.getByRole('dialog');
    const shell = container.querySelector('.app-shell')!;
    expect(dialog.closest('.work-screen')).toBeNull();
    expect(dialog.parentElement!.parentElement).toBe(shell); // dialog → backdrop → .app-shell
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement();
  });
  it('still renders inline when there is no .app-shell (isolated usage / tests)', () => {
    render(<div data-testid="host"><BottomSheet open onClose={() => {}} title="t">x</BottomSheet></div>);
    expect(screen.getByTestId('host')).toContainElement(screen.getByRole('dialog'));
  });
});
