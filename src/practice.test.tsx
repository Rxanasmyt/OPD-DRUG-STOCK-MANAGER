import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import LoginScreen from './screens/LoginScreen';
import MoreScreen from './screens/MoreScreen';
import UserManual from './screens/UserManual';
import { PaperLedger } from './components/PaperLedger';
import { renderWithApp } from './test-utils/renderWithApp';
import { fireAuth } from './test-utils/firebaseTestDouble';
import { PRACTICE } from './practice';
import type { Med } from './types';

afterEach(() => vi.unstubAllGlobals());
const atPractice = () => vi.stubGlobal('location', new URL(PRACTICE.url));

describe('links to the practice site', () => {
  it('stands on the login page and in "เพิ่มเติม", and opens beside the real app', async () => {
    const login = renderWithApp(<LoginScreen />);
    fireAuth(null);
    const a = await screen.findByTestId('open-practice');
    expect(a).toHaveAttribute('href', PRACTICE.url);
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveTextContent('ไม่กระทบของจริง');
    login.unmount();
    renderWithApp(<MoreScreen />);
    expect(screen.getByTestId('more-open-practice')).toHaveAttribute('href', PRACTICE.url);
  });

  it('is not offered inside the practice site itself', async () => {
    atPractice();
    const login = renderWithApp(<LoginScreen />);
    fireAuth(null);
    await waitFor(() => expect(screen.getByTestId('open-manual')).toBeInTheDocument());
    expect(screen.queryByTestId('open-practice')).toBeNull();
    login.unmount();
    renderWithApp(<MoreScreen />);
    expect(screen.queryByTestId('more-open-practice')).toBeNull();
  });

  it('is never the address of the real app, and the manual explains it', () => {
    expect(new URL(PRACTICE.url).host).not.toBe('opd-drug-stock.web.app');
    render(<UserManual onClose={() => {}} />);
    expect(document.getElementById('um-practice')).toHaveTextContent(new URL(PRACTICE.url).host);
  });
});

it('the paper card may break "1x100+92" before the plus on a narrow phone, and still reads as one figure', () => {
  const med = { id: 'm', name: 'AMLODIPINE 10 mg', code: '1', unit: 'เม็ด', packSize: 100 } as unknown as Med;
  render(<PaperLedger med={med} hasSub={false} yearLabel="70" minLines={1} rows={[{ ts: 0, type: 'reconcile_hosxp', qty: -192, note: '', by: 'x', balance: 548 }]} />);
  const cell = document.querySelector('.pc-row .pc-out')!;
  expect(cell.querySelector('wbr')).not.toBeNull();
  expect(cell).toHaveTextContent('1x100+92192');
});
