import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';

/** A browser history small enough to read: traversal answers later, exactly like the real one. */
let depth = 0;
let mod: typeof import('./backStack');
const goBack = vi.fn();
const settle = () => vi.advanceTimersByTimeAsync(50);
const press = async () => { depth--; mod.handlePop(goBack); await settle(); };
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); mod = await import('./backStack'); depth = 0; goBack.mockReset();
  vi.spyOn(history, 'pushState').mockImplementation(() => { depth++; });
  vi.spyOn(history, 'go').mockImplementation((n) => { setTimeout(() => { depth += n!; mod.handlePop(goBack); }, 10); });
});
// unmount while this test's own fake history is still in place: a late clean-up used to answer into the next test
afterEach(async () => { cleanup(); await vi.advanceTimersByTimeAsync(2000); vi.useRealTimers(); vi.restoreAllMocks(); });
const overlay = (onClose: () => void) => renderHook(({ open }) => mod.useBackClose(open, onClose), { initialProps: { open: true } });

describe('Back button', () => {
  it('closes the sheet and stays on the screen; the next press goes back a screen', async () => {
    mod.setScreenDepth(1); await settle();
    const sheet = overlay(() => sheet.rerender({ open: false })); await settle();
    expect(depth).toBe(2);
    await press();
    expect(goBack).not.toHaveBeenCalled();
    expect(depth).toBe(1);
    await press();
    expect(goBack).toHaveBeenCalledOnce();
  });
  it('closing with ✕ removes the entry again, so Back is not eaten', async () => {
    const sheet = overlay(() => {}); await settle();
    sheet.rerender({ open: false }); await settle();
    expect(depth).toBe(0);
    expect(goBack).not.toHaveBeenCalled();
  });
  it('a sheet that refuses to close (unsaved form) keeps answering to Back', async () => {
    const refuse = vi.fn(); overlay(refuse); await settle();
    await press(); await press();
    expect(refuse).toHaveBeenCalledTimes(2);
    expect(depth).toBe(1);
  });
  it('closes the newest first, and leaves history alone when a sheet closes as a screen opens', async () => {
    const order: string[] = [];
    const a = overlay(() => { order.push('a'); a.rerender({ open: false }); }); const b = overlay(() => { order.push('b'); b.rerender({ open: false }); }); await settle();
    await press();
    expect(order).toEqual(['b']);
    const pushes = vi.mocked(history.pushState).mock.calls.length;
    a.rerender({ open: false }); mod.setScreenDepth(1); await settle();
    expect(vi.mocked(history.pushState).mock.calls.length).toBe(pushes);
    expect(history.go).not.toHaveBeenCalled();
  });
});
