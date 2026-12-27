// Real bug: the 4–7 Dec 2026 HOSxP batch was saved with covered date 2012-07-04 — its file name "4-7-12" (meant: 4–7 Dec) parsed as
// day 4, month 7, year (20)12, and a date taken from the FILE NAME was never checked against the app's go-live date the way the file's own
// title date is. In the weeks after, that name is read as what it means; any other time it leaves the range empty for the pharmacist to choose.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const MED = { id: 'm1', code: 'MED-0001', name: 'Paracetamol 500mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 40, bin: 'A1', used30: 300, usedPrev30: 300, volatility: 0 };

function Harness({ fileName }: { fileName: string }) {
  const { state, processHosxpFile } = useApp();
  return (
    <div>
      <button onClick={() => processHosxpFile(new File(['Paracetamol 500mg,10'], fileName, { type: 'text/csv' }))}>attach</button>
      <div data-testid="range">{state.hosxpFileInfo ? state.hosxpCoveredFrom + '|' + state.hosxpCoveredTo : 'none'}</div>
    </div>
  );
}

async function attach(fileName: string) {
  const user = userEvent.setup();
  renderWithApp(<Harness fileName={fileName} />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  await user.click(screen.getByRole('button', { name: 'attach' }));
  await waitFor(() => expect(screen.getByTestId('range').textContent).not.toBe('none'));
  return screen.getByTestId('range').textContent;
}

describe('processHosxpFile — a date read from the file name', () => {
  afterEach(() => vi.useRealTimers());
  it('"4-7-12.csv" is the 4th to the 7th of December when attached in December', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 8, 2));
    expect(await attach('4-7-12.csv')).toBe('2026-12-04|2026-12-07');
  });
  it('"4-7-12.csv" is not used as the covered range months later (it is no more 4 July 2012 than it was)', async () => {
    vi.setSystemTime(Date.UTC(2027, 2, 8, 2));
    expect(await attach('4-7-12.csv')).toBe('|');
  });
  it('a plausible past date in the file name is still used', async () => {
    expect(await attach('usage_2026-11-20.csv')).toBe('2026-11-20|2026-11-20');
  });
});
