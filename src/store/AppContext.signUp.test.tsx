// signUp: self-registration (Auth account + inactive tech profile + username claim). Had no tests at all.
// The last two cases guard the cleanup rule: a REJECTED profile write means the Auth account is orphaned and must be deleted so the person can retry, but a
// TIMED-OUT write may still land later (offline queue) — deleting the Auth account then leaves a profile + claimed username with no login behind them.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { writeBatch } from 'firebase/firestore';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { seedDoc, getLastBatchWrites } from '../test-utils/firebaseTestDouble';
import { TimeoutError } from '../utils/timeout';

function Harness({ username = 'newbie', password = 'secret1', name = 'สมชาย ใจดี' }: { username?: string; password?: string; name?: string }) {
  const { state, setAuthUsername, setAuthPassword, setAuthName, signUp } = useApp();
  return (
    <div>
      <button onClick={() => { setAuthUsername(username); setAuthPassword(password); setAuthName(name); }}>fill</button>
      <button onClick={() => void signUp()}>submit</button>
      <div data-testid="err">{state.authError ?? ''}</div>
    </div>
  );
}

const fillAndSubmit = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'fill' }));
  await user.click(screen.getByRole('button', { name: 'submit' }));
};

describe('signUp', () => {
  const deleteUser = vi.fn(async () => undefined);
  beforeEach(() => {
    vi.mocked(createUserWithEmailAndPassword).mockReset();
    vi.mocked(createUserWithEmailAndPassword).mockResolvedValue({ user: { uid: 'new1', delete: deleteUser } } as never);
    deleteUser.mockClear();
  });

  it('rejects empty fields, a bad username and a short password before touching Auth', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness name="" />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByTestId('err').textContent).toContain('กรอกชื่อ'));
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('rejects an invalid username format', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness username="Bad Name!" />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByTestId('err').textContent).toContain('ชื่อผู้ใช้'));
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('rejects a password shorter than 6 characters', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness password="123" />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByTestId('err').textContent).toContain('6'));
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('refuses a username that is already claimed, without creating an Auth account', async () => {
    seedDoc('usernames/newbie', { uid: 'someone' });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByTestId('err').textContent).toContain('มีคนใช้แล้ว'));
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('creates an INACTIVE tech profile and claims the username in one batch', async () => {
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await fillAndSubmit(user);
    await waitFor(() => expect(getLastBatchWrites().length).toBe(2));
    const [profile, claim] = getLastBatchWrites();
    expect(profile!.path).toBe('users/new1');
    expect(profile!.data).toMatchObject({ username: 'newbie', role: 'tech', active: false, name: 'สมชาย ใจดี' });
    expect(claim!.path).toBe('usernames/newbie');
    expect(claim!.data).toEqual({ uid: 'new1' });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('deletes the orphaned Auth account when the profile write is REJECTED (e.g. the username was claimed meanwhile)', async () => {
    vi.mocked(writeBatch).mockReturnValueOnce({ set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => { throw Object.assign(new Error('denied'), { code: 'permission-denied' }); }) } as never);
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await fillAndSubmit(user);
    await waitFor(() => expect(deleteUser).toHaveBeenCalledTimes(1));
  });

  it('does NOT delete the Auth account when the profile write TIMED OUT (it may still land from the offline queue)', async () => {
    vi.mocked(writeBatch).mockReturnValueOnce({ set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => { throw new TimeoutError(); }) } as never);
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await fillAndSubmit(user);
    await waitFor(() => expect(screen.getByTestId('err').textContent).toContain('เข้าสู่ระบบ')); // told to sign in, not to sign up again
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
