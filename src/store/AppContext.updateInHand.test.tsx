// A new version that arrives while a file is open waits until it is put away, and then comes back to the same screen.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, hasListener } from '../test-utils/firebaseTestDouble';
import { writeDraft } from '../utils/draft';
import { takePlace, keepPlace } from '../utils/autoUpdate';

const applySW = vi.fn();
let ready: (() => void) | undefined;
vi.mock('virtual:pwa-register', () => ({ registerSW: (o: { onNeedRefresh?: () => void }) => { ready = o.onNeedRefresh; return applySW; } }));

function Harness() {
  const { state, go, addToCart } = useApp() as unknown as { state: { screen: string }; go: (s: string) => void; addToCart?: unknown };
  void addToCart;
  return <><i data-testid="at">{state.screen}</i><button onClick={() => go('receive')}>receive</button></>;
}
const setup = async () => {
  renderWithApp(<Harness />);
  await signInAs('u1', { role: 'admin', name: 'ทดสอบ Admin', username: 'test' });
  await waitFor(() => expect(hasListener('meta/settings')).toBe(true));
  await waitFor(() => expect(ready).toBeTruthy());
};
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); applySW.mockClear(); ready = undefined; });
afterEach(() => vi.useRealTimers());

describe('a new version while something is in hand', () => {
  it('waits for the open slip, then takes over and remembers the screen', async () => {
    await setup();
    fireEvent.click(screen.getByText('receive'));
    writeDraft('whslip', 'u1', { doc: { rows: [] } });
    vi.useFakeTimers({ now: Date.now() });
    fireEvent.pointerDown(document.body);
    await act(async () => { ready!(); await vi.advanceTimersByTimeAsync(20000); });
    expect(applySW).not.toHaveBeenCalled();
    writeDraft('whslip', 'u1', null);
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(applySW).toHaveBeenCalled();
    expect(takePlace()).toBe('receive');
  });
  it('opens the screen it was on, and the first screen when none was kept or it needs more than its name', async () => {
    keepPlace('receive'); await setup();
    await waitFor(() => expect(screen.getByTestId('at')).toHaveTextContent('receive'));
  });
  it('never opens a screen that cannot stand on its own', async () => {
    keepPlace('tconfirm'); await setup();
    await waitFor(() => expect(screen.getByTestId('at')).toHaveTextContent('home'));
  });
});
