// Admin account management: edit another account's display name / department (names stay unique, the old name is remembered),
// and granting / taking away Admin on someone else asks first.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminScreen from './AdminScreen';
import ConfirmDialog from '../components/ConfirmDialog';
import Toast from '../components/Toast';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener, seedDoc, seedCollection, getLastTransactionWrites } from '../test-utils/firebaseTestDouble';

const NOW = Date.now();
const U = (id: string, over: Record<string, unknown> = {}) => ({ id, role: 'pharm', name: 'ชื่อ ' + id, username: id, dept: 'เภสัชกรรม', active: true, createdAt: 1, lastLogin: NOW, ...over });
async function setup(users: Record<string, unknown>[]) {
  renderWithApp(<><AdminScreen /><ConfirmDialog /><Toast /></>);
  await signInAs('boss', { role: 'admin', name: 'ผู้ดูแลหลัก', username: 'boss' });
  await waitFor(() => expect(hasListener('users')).toBe(true));
  fireCollection('users', [U('boss', { role: 'admin', name: 'ผู้ดูแลหลัก' }), ...users]);
  // the last-admin guard re-reads every account returned by the admin query (seedCollection) inside the transaction (seedDoc)
  seedCollection('users', [U('boss', { role: 'admin', name: 'ผู้ดูแลหลัก' }), ...users].filter((u) => (u as { role: string }).role === 'admin'));
  for (const u of [U('boss', { role: 'admin', name: 'ผู้ดูแลหลัก' }), ...users]) { const { id, ...rest } = u as { id: string }; seedDoc('users/' + id, rest); }
}

describe('AdminScreen — edit another account', () => {
  it('renames an account and department; writes the old name into previousNames; never touches role/active', async () => {
    const user = userEvent.setup();
    await setup([U('asma', { name: 'อัสมา คำเจริญ', previousNames: ['อัสมา'] })]);
    await user.click(await screen.findByTestId('edit-user-asma'));
    const name = screen.getByLabelText('ชื่อที่แสดงในแอป');
    await user.clear(name);
    await user.type(name, '  ภก.อัสมา   คำเจริญ ');
    await user.click(screen.getByTestId('save-user-edit'));
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.path === 'users/asma')).toBe(true));
    const w = getLastTransactionWrites().find((x) => x.path === 'users/asma')!;
    expect(w.data).toEqual({ name: 'ภก.อัสมา คำเจริญ', dept: 'เภสัชกรรม', previousNames: ['อัสมา', 'อัสมา คำเจริญ'] });
    expect(w.data).not.toHaveProperty('role');
    expect(w.data).not.toHaveProperty('active');
  });
  it('blocks a name another account already uses (case/space-insensitive) and disables save', async () => {
    const user = userEvent.setup();
    await setup([U('asma', { name: 'อัสมา' }), U('kim', { name: 'Kim Lee' })]);
    await user.click(await screen.findByTestId('edit-user-asma'));
    const name = screen.getByLabelText('ชื่อที่แสดงในแอป');
    await user.clear(name);
    await user.type(name, 'kim   LEE');
    expect(await screen.findByRole('alert')).toHaveTextContent('@kim');
    expect(screen.getByTestId('save-user-edit')).toBeDisabled();
  });
  it('rejects an empty / too-short name', async () => {
    const user = userEvent.setup();
    await setup([U('asma', { name: 'อัสมา' })]);
    await user.click(await screen.findByTestId('edit-user-asma'));
    const name = screen.getByLabelText('ชื่อที่แสดงในแอป');
    await user.clear(name);
    await user.type(name, 'ก');
    expect(screen.getByTestId('save-user-edit')).toBeDisabled();
  });
  it('lists the active Admin accounts when there is more than one', async () => {
    await setup([U('nasreen', { role: 'admin', name: 'นัสรีน' }), U('asma', { name: 'อัสมา' })]);
    const box = await screen.findByTestId('admin-summary');
    expect(box).toHaveTextContent('2 บัญชี');
    expect(box).toHaveTextContent('นัสรีน');
    expect(box).toHaveTextContent('ผู้ดูแลหลัก (คุณ)');
    expect(box).not.toHaveTextContent('อัสมา');
  });
});

describe('AdminScreen — taking away Admin from another account', () => {
  it('asks first, naming the person; declining leaves the role alone', async () => {
    const user = userEvent.setup();
    await setup([U('nasreen', { role: 'admin', name: 'นัสรีน' })]);
    const card = (await screen.findByText('นัสรีน')).closest('div')!.parentElement!.parentElement!.parentElement!;
    const pharmBtn = Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'เภสัชกร')!;
    fireEvent.click(pharmBtn);
    const dlg = await screen.findByRole('alertdialog');
    expect(dlg).toHaveTextContent('ถอนสิทธิ์ Admin ของ นัสรีน');
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    await waitFor(() => expect(screen.queryByText(/ถอนสิทธิ์ Admin ของ/)).toBeNull());
    expect(getLastTransactionWrites().some((w) => w.path === 'users/nasreen')).toBe(false);
  });
  it('confirming takes Admin away (the last-admin guard still applies)', async () => {
    const user = userEvent.setup();
    await setup([U('nasreen', { role: 'admin', name: 'นัสรีน' })]);
    const card = (await screen.findByText('นัสรีน')).closest('div')!.parentElement!.parentElement!.parentElement!;
    fireEvent.click(Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'เภสัชกร')!);
    await screen.findByRole('alertdialog');
    const buttons = screen.getAllByRole('button').filter((b) => b.closest('[role=alertdialog]'));
    await user.click(buttons[buttons.length - 1]!); // the confirm button
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.path === 'users/nasreen' && (w.data as { role?: string }).role === 'pharm')).toBe(true));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByText(/เปลี่ยนบทบาทไม่สำเร็จ|เปลี่ยนสถานะไม่สำเร็จ|invalid-argument/)).toBeNull(); // the real bug surfaced as this toast
  });
  it('disabling another Admin works too (this used to fail with invalid-argument: a read after the first write)', async () => {
    const user = userEvent.setup();
    await setup([U('nasreen', { role: 'admin', name: 'นัสรีน' })]);
    const card = (await screen.findByText('นัสรีน')).closest('div')!.parentElement!.parentElement!.parentElement!;
    fireEvent.click(Array.from(card.querySelectorAll('button')).find((b) => /ปิดใช้งานบัญชี/.test(b.getAttribute('aria-label') ?? ''))!);
    // it names who will be locked out, and does nothing until answered
    expect((await screen.findByRole('alertdialog')).textContent).toMatch(/ปิดใช้งานบัญชีของ .*@nasreen/);
    expect(getLastTransactionWrites().some((w) => w.path === 'users/nasreen')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'ยืนยัน' }));
    await waitFor(() => expect(getLastTransactionWrites().some((w) => w.path === 'users/nasreen' && (w.data as { active?: boolean }).active === false)).toBe(true));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByText(/เปลี่ยนบทบาทไม่สำเร็จ|เปลี่ยนสถานะไม่สำเร็จ|invalid-argument/)).toBeNull();
    void user;
  });
  it('the last active Admin cannot be demoted or disabled', async () => {
    renderWithApp(<><AdminScreen /><ConfirmDialog /><Toast /></>);
    await signInAs('boss', { role: 'admin', name: 'ผู้ดูแลหลัก', username: 'boss' });
    await waitFor(() => expect(hasListener('users')).toBe(true));
    fireCollection('users', [U('boss', { role: 'admin', name: 'ผู้ดูแลหลัก' }), U('nasreen', { role: 'admin', name: 'นัสรีน', active: false })]);
    seedCollection('users', [U('boss', { role: 'admin', name: 'ผู้ดูแลหลัก' }), U('nasreen', { role: 'admin', name: 'นัสรีน', active: false })]);
    seedDoc('users/boss', { role: 'admin', name: 'ผู้ดูแลหลัก', username: 'boss', dept: 'x', active: true });
    seedDoc('users/nasreen', { role: 'admin', name: 'นัสรีน', username: 'nasreen', dept: 'x', active: false });
    // only boss is an ACTIVE admin: disabling boss himself is refused (confirm first, then the guard)
    const card = (await screen.findByText('ผู้ดูแลหลัก')).closest('div')!.parentElement!.parentElement!.parentElement!;
    fireEvent.click(Array.from(card.querySelectorAll('button')).find((b) => /ปิดใช้งานบัญชี/.test(b.getAttribute('aria-label') ?? ''))!);
    await screen.findByRole('alertdialog');
    const buttons = screen.getAllByRole('button').filter((b) => b.closest('[role=alertdialog]'));
    fireEvent.click(buttons[buttons.length - 1]!);
    await screen.findByText(/Admin ที่ใช้งานอยู่คนสุดท้าย/);
    expect(getLastTransactionWrites().some((w) => w.path === 'users/boss')).toBe(false);
  });
});
