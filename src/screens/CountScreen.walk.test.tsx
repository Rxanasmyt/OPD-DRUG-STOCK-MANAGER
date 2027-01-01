// "นับทีละตัว": the day's shelf counts one drug at a time, in shelf order, through the same save as the list.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import App from '../App';
import { renderWithApp } from '../test-utils/renderWithApp';
import { SayYes } from '../test-utils/SayYes';
import { signInAs, fireCollection, hasListener, seedDoc, getLastTransactionWrites, failNextTransactionCommitWritingPathPrefix } from '../test-utils/firebaseTestDouble';

const DAY = 86400000, now = Date.now();
const med = (id: string, name: string, bin: string, o = {}) => ({ id, code: 'MED-' + id, name, unit: 'เม็ด', dosageForm: 'เม็ด', price: 1, had: false, active: true, parSub: 0, parFloor: 100, floor: 60, bin, used30: 0, usedPrev30: 0, volatility: 0, shortDays14: 5, shortQty14: 80, shortLastTs: now - DAY, ...o });
let MEDS = [med('1', 'Farone 10mg', 'B10'), med('2', 'Neartwo 10mg', 'A2', { packSize: 20 }), med('3', 'Midthree 10mg', 'B9', { shortDays14: 9 })];
const counted = (id: string, floor: number) => { MEDS = MEDS.map((m) => (m.id === id ? { ...m, floor, lastCountTs: Date.now() } : m)); fireCollection('meds', MEDS); };

describe('นับทีละตัว', () => {
  it('walks the shelves in order, moves on by itself after a save, skips, and sums up', async () => {
    renderWithApp(<><App /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
    fireCollection('meds', MEDS); fireCollection('lots', []);
    fireEvent.click(await screen.findByRole('button', { name: /ยอดบนชั้นไม่ตรง — ควรนับก่อน/ }));
    fireEvent.click(await screen.findByTestId('walk-start'));
    const w = within(await screen.findByTestId('count-walk'));
    expect(w.getByText('A2')).toBeInTheDocument(); // A2, B9, B10: numbers in a shelf code sort as numbers
    expect(screen.getByTestId('walk-save')).toBeDisabled();
    fireEvent.change(w.getByLabelText('กล่องที่นับได้ Neartwo 10mg'), { target: { value: '3' } });
    fireEvent.change(w.getByLabelText(/เศษนอกกล่องที่นับได้ Neartwo/), { target: { value: '5' } });
    expect(w.getByText('65 เม็ด')).toBeInTheDocument();
    expect(w.getByText('ในแอป 60 · เกิน 5')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('walk-save'));
    await waitFor(() => expect(getLastTransactionWrites()).toEqual(expect.arrayContaining([expect.objectContaining({ data: expect.objectContaining({ type: 'count', medId: '2', qty: 5, loc: 'floor' }) })])));
    counted('2', 65);
    await w.findByText('B9');
    expect(w.getByText(/บันทึกแล้ว: Neartwo 10mg ปรับเพิ่ม 5 เม็ด/)).toBeInTheDocument();
    expect(screen.getByTestId('walk-progress')).toHaveTextContent('1 / 3');
    fireEvent.click(w.getByRole('button', { name: 'ข้าม' }));
    await w.findByText('B10');
    counted('1', 60); // counted on another device meanwhile
    const end = within(await screen.findByTestId('walk-end'));
    expect(end.getByText('นับแล้ว 2 ตัว')).toBeInTheDocument();
    expect(end.getByText(/แก้ยอดให้ตรงของจริง 1 ตัว · ข้ามไว้ 1 ตัว/)).toBeInTheDocument();
    fireEvent.click(end.getByRole('button', { name: 'กลับไปนับตัวที่ข้าม' }));
    await w.findByText('B9');
  });

  it('puts the cursor in the next drug at once, and never takes it from a field the person has touched', async () => {
    MEDS = [med('1', 'Farone 10mg', 'B10', { packSize: 10 }), med('2', 'Neartwo 10mg', 'A2', { packSize: 20 }), med('3', 'Midthree 10mg', 'B9', { shortDays14: 9 })];
    renderWithApp(<><App /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
    fireCollection('meds', MEDS); fireCollection('lots', []);
    fireEvent.click(await screen.findByRole('button', { name: /ยอดบนชั้นไม่ตรง — ควรนับก่อน/ }));
    fireEvent.click(await screen.findByTestId('walk-start'));
    const w = within(await screen.findByTestId('count-walk'));
    const loose = w.getByLabelText(/เศษนอกกล่องที่นับได้ Neartwo/);
    fireEvent.pointerDown(loose); loose.focus(); // tapped before the sheet had placed its own cursor
    await new Promise((r) => setTimeout(r, 120));
    expect(loose).toHaveFocus();
    fireEvent.click(w.getByRole('button', { name: 'ข้าม' })); // B9: one field
    expect(w.getByLabelText('นับได้ Midthree 10mg')).toHaveFocus();
    fireEvent.click(w.getByRole('button', { name: 'ข้าม' })); // B10: boxes first
    expect(w.getByLabelText('กล่องที่นับได้ Farone 10mg')).toHaveFocus();
  });

  it('goes on to the next shelf at once, and comes back to a count that could not be saved', async () => {
    MEDS = [med('1', 'Farone 10mg', 'B10'), med('2', 'Neartwo 10mg', 'A2'), med('3', 'Midthree 10mg', 'B9', { shortDays14: 9 })];
    renderWithApp(<><App /><SayYes /></>);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    MEDS.forEach((m) => seedDoc('meds/' + m.id, m));
    fireCollection('meds', MEDS); fireCollection('lots', []);
    fireEvent.click(await screen.findByRole('button', { name: /ยอดบนชั้นไม่ตรง — ควรนับก่อน/ }));
    fireEvent.click(await screen.findByTestId('walk-start'));
    const w = within(await screen.findByTestId('count-walk'));
    const type = (name: string, v: string) => { fireEvent.change(w.getByLabelText('นับได้ ' + name), { target: { value: v } }); fireEvent.click(screen.getByTestId('walk-save')); };
    failNextTransactionCommitWritingPathPrefix('meds/2', 2);
    type('Neartwo 10mg', '58');
    await w.findByText('B9'); // the live records have not said anything yet
    expect(screen.getByTestId('walk-progress')).toHaveTextContent('1 / 3');
    await waitFor(() => expect(screen.getByTestId('walk-progress')).toHaveTextContent('0 / 3')); // refused
    type('Midthree 10mg', '60'); await w.findByText('B10');
    expect(document.querySelectorAll('.cw-card')).toHaveLength(1); // the drugs already counted used to stay above, one more after each save
    type('Farone 10mg', '60');
    await w.findByLabelText('นับได้ Neartwo 10mg'); // back to the one that is still missing, with what was typed
    expect(w.getByLabelText('นับได้ Neartwo 10mg')).toHaveValue('58');
    fireEvent.click(screen.getByTestId('walk-save'));
    const end = within(await screen.findByTestId('walk-end'));
    expect(end.getByTestId('walk-open')).toHaveTextContent('กำลังบันทึกอีก 3 ตัว'); // saved, but this device has not heard it back yet
    counted('1', 60); counted('2', 58); counted('3', 60);
    await waitFor(() => expect(screen.queryByTestId('walk-open')).toBeNull());
    expect(end.getByText('นับแล้ว 3 ตัว')).toBeInTheDocument();
    expect(end.getByText(/แก้ยอดให้ตรงของจริง 1 ตัว/)).toBeInTheDocument();
  });
});
