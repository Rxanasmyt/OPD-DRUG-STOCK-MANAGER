// A file let go beside the box used to be opened by the browser in place of the app.
import { describe, it, expect } from 'vitest';
import { act, createEvent, fireEvent, screen, waitFor } from '@testing-library/react';
import { DropAnywhere } from './DropAnywhere';
import { AttachQueue } from './AttachQueue';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { fireCollection, hasListener, signInAs } from '../test-utils/firebaseTestDouble';

let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return <><DropAnywhere /><AttachQueue door="hosxp" /></>; };
const file = (text: string, name: string) => { const u = new TextEncoder().encode(text), f = new File([u], name); Object.defineProperty(f, 'arrayBuffer', { value: async () => u.buffer.slice(0) }); return f; };
const drop = (files: File[]) => { const dataTransfer = { files, types: ['Files'] }, e = createEvent.drop(document.body, { dataTransfer }); fireEvent(document.body, e); return e.defaultPrevented; };
const REPORT = (q: number) => `No.,รายการยา,ความแรง,หน่วย,จำนวน\n1,Paracetamol 500 mg,,เม็ด,${q}`, SLIP = 'ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001\n9100001,Testazole 400mg tab 400mg,5 X 70,140.00,700.00,25/5/2571,ADV,T1,6';
async function boot() {
  renderWithApp(<Probe />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 't' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  act(() => { fireCollection('meds', [{ id: 'm1', code: 'M1', name: 'Paracetamol 500 mg', unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 9, parFloor: 9, floor: 100, bin: 'A', used30: 0, usedPrev30: 0, volatility: 0 }]); });
}
describe('files dropped anywhere', () => {
  it('go to the screen they belong to; further days wait their turn and are named', async () => {
    await boot();
    expect(drop([file(REPORT(2), 'b_26-12-69.csv'), file(REPORT(1), 'a_25-12-69.csv')])).toBe(true); // the browser does not open it
    await waitFor(() => expect(app.state.hosxpFileInfo?.name).toBe('a_25-12-69.csv')); // the older day first
    expect(app.state.screen).toBe('reconcile');
    expect(screen.getByTestId('attach-queue')).toHaveTextContent('รอคิวอีก 1 ไฟล์b_26-12-69.csv');
    drop([file(SLIP, 'slip.csv')]);
    await waitFor(() => expect(app.state.screen).toBe('receive'));
    expect(app.state.attachQueue.map((q) => q.file.name)).toEqual(['b_26-12-69.csv', 'slip.csv']);
    expect(app.state.hosxpRows).toHaveLength(1); // the open file is not disturbed
  });
  it('a file that stopped halfway cannot be replaced: the rest of it would never be deducted', async () => {
    await boot();
    drop([file('No.,รายการยา,ความแรง,หน่วย,จำนวน\n1,Paracetamol 500 mg,,เม็ด,1\n2,Other,,เม็ด,4', 'a.csv')]);
    await waitFor(() => expect(app.state.hosxpRows).toHaveLength(2));
    act(() => { app.setHosxpCoveredFrom('2026-12-25'); });
    act(() => { (app.state.hosxpAppliedRowIndexes as number[]).push(0); });
    await act(async () => { await app.attachFiles([file(REPORT(9), 'c.csv')], { replace: true }); });
    expect(app.state.hosxpFileInfo?.name).toBe('a.csv');
    expect(app.state.attachQueue.map((q) => q.file.name)).toEqual(['c.csv']);
  });
  it('says why a file cannot be used', async () => {
    await boot();
    drop([file('\u00ff', 'x.csv')]);
    expect(await screen.findByRole('alert')).toHaveTextContent('x.csvไม่พบตารางยา');
  });
});
