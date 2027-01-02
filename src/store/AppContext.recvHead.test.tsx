// A receipt half done when the app reloads comes back whole (number, kind, lender), and its number does not stay behind for the next paper.
import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithApp } from '../test-utils/renderWithApp';
import { fireCollection, hasListener, signInAs } from '../test-utils/firebaseTestDouble';
import { useApp } from './AppContext';

const MED = { id: 'M1', code: 'M1', name: 'ยาทดสอบ 10 mg', cat: 'ยาเม็ด', unit: 'เม็ด', parFloor: 100, parSub: 500, floor: 0, active: true };
let app: ReturnType<typeof useApp>;
function Probe() { app = useApp(); const s = app.state; return <output data-testid="p">{[s.recvItems.length, s.recvNo, s.recvKind, s.recvLender].join('|')}</output>; }
const open = async (uid = 'u1') => {
  const r = renderWithApp(<Probe />);
  await signInAs(uid, { role: 'pharm', name: 'ผู้ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  await act(async () => { fireCollection('meds', [MED]); fireCollection('lots', []); });
  return r;
};
const shows = (t: string) => waitFor(() => expect(screen.getByTestId('p').textContent).toBe(t));
const fill = async () => {
  await act(async () => { await app.addRecvMany([{ medId: 'M1' as never, qty: 100 }]); });
  await act(async () => { app.setRecvNo('900123'); app.setRecvKind('loan'); app.setRecvLender('รพ.ตัวอย่าง'); });
  await shows('1|900123|loan|รพ.ตัวอย่าง');
};

describe('what belongs to the whole receipt', () => {
  it('comes back with the lines after a reload, for that person only', async () => {
    const a = await open(); await fill(); a.unmount();
    const other = await open('u2'); await shows('0|||'); other.unmount();
    await open(); await shows('1|900123|loan|รพ.ตัวอย่าง');
  });
  it('goes when the last line is deleted', async () => {
    await open(); await fill();
    await act(async () => { app.removeRecvItem(0); });
    await shows('0|||');
  });
});
