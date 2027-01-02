// Two lists in meta/settings are added to by whoever is admin at the moment: HOSxP names to skip every day, and days marked as already deducted. They were saved as
// "the list on my screen plus one", so a second admin (or a screen whose settings had not arrived yet) wiped what the first had just added.
import { describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, seedDoc, hasListener, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';
import * as csv from '../utils/csv';
import { seedCollection } from '../test-utils/firebaseTestDouble';

let app: ReturnType<typeof useApp>;
function Grab() { const a = useApp(); useEffect(() => { app = a; }); app = a; return null; }
async function setup() {
  renderWithApp(<Grab />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meta/settings')).toBe(true));
  await waitFor(() => expect(app.state.role).toBe('admin'));
}
const saved = () => getLastTransactionWrites().find((w) => w.path === 'meta/settings')?.data as Record<string, unknown> | undefined;

describe('lists in the settings', () => {
  it('a name to skip is added to the list on the server, not to the older one on this screen', async () => {
    await setup();
    seedDoc('meta/settings', { hosxpIgnoredNames: ['from another admin'] });
    await app.ignoreHosxpName('Saline 5 ml', true);
    const list = saved()?.hosxpIgnoredNames as string[];
    expect(list).toHaveLength(2);
    expect(list[0]).toBe('from another admin');
    seedDoc('meta/settings', { hosxpIgnoredNames: list });
    await app.ignoreHosxpName('Saline 5 ml', false);
    expect(saved()?.hosxpIgnoredNames).toEqual(['from another admin']);
  });

  it('a day marked as deducted leaves the days other admins marked', async () => {
    await setup();
    const other = { iso: '2026-11-02', by: 'ก', ts: 1, note: 'x' };
    seedDoc('meta/settings', { reconcileAcks: [other] });
    await app.ackReconcileDay('2026-11-03', true);
    const list = saved()?.reconcileAcks as { iso: string }[];
    expect(list.map((a) => a.iso)).toEqual(['2026-11-02', '2026-11-03']);
    seedDoc('meta/settings', { reconcileAcks: list });
    await app.ackReconcileDay('2026-11-03', false);
    expect(saved()?.reconcileAcks).toEqual([other]);
  });
});

describe('the file of shelf refills', () => {
  it('has the time of day in the column เวลา', async () => {
    const out = vi.spyOn(csv, 'downloadCsv').mockResolvedValue('saved');
    await setup();
    const row = { id: 'r1', type: 'transfer_to_floor' as const, name: 'ยา A', qty: 10, unit: 'เม็ด', from: 'substock', to: 'floor', by: 'ก', ts: Date.parse('2026-12-28T09:05:00+07:00') };
    seedCollection('txs', [row]);
    await app.exportFloorRefillsCsv([row]);
    const rows = out.mock.calls[0]![0] as (string | number)[][];
    expect(rows[1]!.slice(0, 2)).toEqual(['2026-12-28', '09:05']);
    out.mockRestore();
  });
});
