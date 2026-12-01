// The live txs window (300 rows) can hold nothing but a CANCELLED reconcile (original + its "ย้อนการตัดยอด HOSxP" reversal). That window proves no coverage, so the
// one-off server read of the latest covered date must still run — and because the original and its reversal share the same coveredTo, the answer must come back
// "uncertain" (never "covered through that day").
import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedCollection } from '../test-utils/firebaseTestDouble';

function Show() {
  const { state } = useApp();
  return <div data-testid="fetched">{JSON.stringify(state.lastReconcileFetched ?? null)}</div>;
}

describe('last-covered-date server fallback', () => {
  it('runs when the live window only holds a cancelled reconcile, and reports it as uncertain', async () => {
    renderWithApp(<Show />);
    await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []);
    const cov = { coveredFrom: '2026-11-18', coveredTo: '2026-11-18' };
    const rows = [
      { type: 'reconcile_hosxp', medId: 'a', name: 'A', qty: -5, unit: 'เม็ด', by: 'x', ts: 1000, ...cov },
      { type: 'reconcile_hosxp', medId: 'a', name: 'A', qty: 5, reportedQty: -5, unit: 'เม็ด', by: 'x', ts: 2000, reason: 'ย้อนการตัดยอด HOSxP', ...cov },
    ];
    seedCollection('txs', rows);
    await waitFor(() => expect(hasListener('txs')).toBe(true));
    fireCollection('txs', rows);
    await waitFor(() => expect(screen.getByTestId('fetched').textContent).toContain('"coveredTo":"2026-11-18"'));
    expect(screen.getByTestId('fetched').textContent).toContain('"uncertain":true');
  });
});
