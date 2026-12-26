// UI polish round: clearer ring legend + highlighted to-do rows on Home; Receive shows a Thai date, a wrapping 🚨 badge and folds the print
// block once the round is fully printed; Count uses the one-line info row.
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import HomeScreen from './HomeScreen';
import ReceiveScreen from './ReceiveScreen';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc } from '../test-utils/firebaseTestDouble';
import { thDateWithWeekday, isoDate } from '../utils/format';

const base = { code: 'MED-0001', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 300, usedPrev30: 300, volatility: 1, active: true };

describe('UI polish', () => {
  it('Home: the ring legend names its real bands; a row that needs doing is tinted', async () => {
    renderWithApp(<HomeScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...base, id: 'm1', name: 'A' }]); fireCollection('lots', []);
    await screen.findByText('ต่ำมาก (< ⅓ ของ Max)');
    expect(screen.queryByText(/34% ของ par/)).toBeNull();
    const todo = document.querySelectorAll('[data-todo]');
    expect(todo.length).toBeGreaterThan(0);
  });
  it('Receive: Thai date, wrapping emergency badge, print block folded once every sheet of the round is printed', async () => {
    for (const c of ['tab', 'liquid', 'injection', 'external']) seedDoc('whRequestRounds/' + c, { printedAt: Date.now(), printedBy: 'x', lines: {} });
    renderWithApp(<ReceiveScreen />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [{ ...base, id: 'm1', name: 'Emergency drug', floor: 5 }]); fireCollection('lots', [{ id: 'l1', medId: 'm1', lotNo: 'A', qty: 5, exp: Date.now() + 400 * 86400000 }]); fireCollection('pendingReceives', []);
    expect(await screen.findByTestId('recv-date')).toHaveTextContent(thDateWithWeekday(isoDate(Date.now())));
    fireEvent.click(screen.getByTestId('recv-tab-order'));
    await waitFor(() => expect(screen.getByTestId('print-block')).not.toHaveAttribute('open'));
    const badge = await screen.findByTestId('below-submin');
    expect(badge.style.whiteSpace).not.toBe('nowrap');
    expect(badge.style.maxWidth).toBe('100%');
  });
});
