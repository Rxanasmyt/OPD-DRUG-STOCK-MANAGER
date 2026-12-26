// Regressions from splitting คืนยา and ยาเสีย / ยาหมดอายุ into two screens.
import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustScreen from './AdjustScreen';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';
import { ContextBar } from '../components/ContextBar';

const MED = { id: 'm1', code: 'MED-1', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0 };

function Harness() {
  const { state, pickAdjType } = useApp();
  return (
    <>
      <div data-testid="hn">{state.adjHn}</div>
      <div data-testid="cart">{state.returnCart.length}</div>
      <button type="button" onClick={() => pickAdjType('damaged')}>open-loss</button>
      <button type="button" onClick={() => pickAdjType('return')}>open-returns</button>
      <AdjustScreen only="return" />
    </>
  );
}

describe('คืนยา cart keeps its patient across screens', () => {
  it('opening ยาเสีย / ยาหมดอายุ and coming back keeps the HN while the cart holds items', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [MED]);
    await user.click(await screen.findByRole('button', { name: 'ทีละหลายตัว' }));
    await user.type(screen.getByPlaceholderText('เช่น 1234567'), '1111');
    await user.type(await screen.findByPlaceholderText('ค้นหาชื่อยา'), MED.name);
    await user.click(await screen.findByText(MED.name));
    await user.type(within(screen.getByText(/จำนวนที่คืน/).closest('label') as HTMLElement).getByRole('textbox'), '5');
    await user.click(screen.getByRole('button', { name: 'ไม่ประสงค์รับยา' }));
    await user.click(screen.getByRole('button', { name: '+ เพิ่มลงตะกร้า' }));
    expect(screen.getByTestId('cart')).toHaveTextContent('1');
    await user.click(screen.getByRole('button', { name: 'open-loss' }));
    await user.click(screen.getByRole('button', { name: 'open-returns' }));
    expect(screen.getByTestId('hn')).toHaveTextContent('1111'); // was wiped → cart would have been saved under the next HN
  });
});

describe('ContextBar', () => {
  it('names the place only where the screen itself does not', () => {
    const { container, rerender } = render(<ContextBar screen="returns" adjType="return" doneKind={null} />);
    expect(container).toBeEmptyDOMElement(); // the page says where returned drugs go
    rerender(<ContextBar screen="adjust" adjType="expired" doneKind={null} />);
    expect(screen.getByText(/กำลังทำงานที่ คลังย่อย Substock/)).toBeInTheDocument();
    rerender(<ContextBar screen="tconfirm" adjType={null} doneKind={null} />);
    expect(screen.getByText(/กำลังทำงานที่ หน้างาน/)).toBeInTheDocument();
  });
});
