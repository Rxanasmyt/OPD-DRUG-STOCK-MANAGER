import { afterEach, describe, it, expect, vi } from 'vitest';
import { revealTheme } from './revealTheme';

type Vt = { startViewTransition?: unknown };
const btn = () => document.createElement('button');
afterEach(() => { delete (document as Vt).startViewTransition; delete document.documentElement.dataset.vt; });

describe('revealTheme', () => {
  it('just switches where the browser has no View Transitions', () => {
    const toggle = vi.fn();
    revealTheme(btn(), toggle);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('switches once inside the transition and cleans up after it', async () => {
    const toggle = vi.fn();
    (document as Vt).startViewTransition = (cb: () => void) => { cb(); return { ready: Promise.resolve(), finished: Promise.resolve() }; };
    revealTheme(btn(), toggle);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBe('theme');
    await Promise.resolve(); await Promise.resolve();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it('still switches when starting the transition fails', () => {
    const toggle = vi.fn();
    (document as Vt).startViewTransition = () => { throw new Error('nope'); };
    revealTheme(btn(), toggle);
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });
});
