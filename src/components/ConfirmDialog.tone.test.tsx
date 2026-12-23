// The dialog's look says how serious the question is — and for ⛔/irreversible ones the filled button is the one that goes back.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const chrome = vi.hoisted(() => ({ confirmDialog: null as { message: string } | null, respondConfirm: vi.fn() }));
vi.mock('../store/AppContext', () => ({ useChrome: () => chrome }));
import ConfirmDialog from './ConfirmDialog';

function ask(message: string) {
  chrome.confirmDialog = { message };
  chrome.respondConfirm.mockClear();
  render(<ConfirmDialog />);
  return { dlg: screen.getByRole('alertdialog'), cancel: screen.getByRole('button', { name: 'ยกเลิก' }), ok: screen.getByRole('button', { name: 'ยืนยัน' }) };
}

describe('ConfirmDialog', () => {
  it('an ordinary question: ยืนยัน is the filled button, focus starts on ยกเลิก', () => {
    const { dlg, cancel, ok } = ask('เปลี่ยนบทบาทของคุณเอง?\nคุณจะเห็นเมนูต่างจากเดิม');
    expect(dlg).toHaveAttribute('data-tone', 'ask');
    expect(cancel).toHaveFocus();
    expect(ok).toHaveClass('btn-primary');
    fireEvent.click(ok);
    expect(chrome.respondConfirm).toHaveBeenCalledWith(true);
  });

  it('⛔ very likely a mistake: the filled button is ยกเลิก, ยืนยัน turns red, and both keep their place', () => {
    const { dlg, cancel, ok } = ask('⛔ น่าจะผิด — นับ หน้างาน: 1 จาก 1 รายการ\n• Sertraline — ตัวเลขใกล้เคียงยอด substock');
    expect(dlg).toHaveAttribute('data-tone', 'stop');
    expect(cancel).toHaveClass('btn-primary');
    expect(ok).toHaveClass('btn-danger');
    expect(cancel.compareDocumentPosition(ok) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dlg).toHaveTextContent('Sertraline');
    fireEvent.click(cancel);
    expect(chrome.respondConfirm).toHaveBeenCalledWith(false);
  });
});
