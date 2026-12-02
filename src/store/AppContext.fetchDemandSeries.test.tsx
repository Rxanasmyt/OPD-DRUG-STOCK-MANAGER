// fetchDemandSeries feeds the Min/Max back-test: demand per REFILL INTERVAL per business day. Weekend dispensing is attached on Monday as ONE Fri–Sun file:
// it must land entirely on Friday (the shelf has to carry the whole weekend), not lose its weekend share.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, seedCollection } from '../test-utils/firebaseTestDouble';

const NOW = Date.parse('2026-01-12T12:00:00+07:00'); // Monday noon
const day = (iso: string, h = 9) => Date.parse(iso + 'T' + String(h).padStart(2, '0') + ':00:00+07:00');

function Harness() {
  const { fetchDemandSeries } = useApp();
  const [out, setOut] = useState('');
  return (
    <div>
      <button onClick={() => void fetchDemandSeries(14).then((r) => setOut(JSON.stringify({ dates: r.dates, byMed: Object.fromEntries(r.byMed) })))}>run</button>
      <div data-testid="out">{out}</div>
    </div>
  );
}

describe('fetchDemandSeries — refill-interval attribution', () => {
  beforeEach(() => vi.setSystemTime(NOW));
  afterEach(() => vi.useRealTimers());

  it('a Fri–Sun catch-up file lands entirely on Friday; single-day files on their own day', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    const row = (qty: number, from: string, to: string, ts: number) => ({ type: 'reconcile_hosxp', name: 'A', medId: 'a', qty, unit: 'u', by: 'x', ts, coveredFrom: from, coveredTo: to });
    seedCollection('txs', [
      row(-20, '2026-01-08', '2026-01-08', day('2026-01-09')),                 // Thu
      row(-60, '2026-01-09', '2026-01-11', day('2026-01-12')),                 // Fri + Sat + Sun, attached Monday
    ]);
    await user.click(screen.getByRole('button', { name: 'run' }));
    await waitFor(() => expect(screen.getByTestId('out').textContent).not.toBe(''));
    const { dates, byMed } = JSON.parse(screen.getByTestId('out').textContent!) as { dates: string[]; byMed: Record<string, number[]> };
    const arr = byMed['a']!;
    expect(arr[dates.indexOf('2026-01-08')]).toBe(20);
    expect(arr[dates.indexOf('2026-01-09')]).toBe(60); // the whole weekend, not 20
    expect(arr.reduce((s, v) => s + v, 0)).toBe(80);   // quantity conserved
  });
});
