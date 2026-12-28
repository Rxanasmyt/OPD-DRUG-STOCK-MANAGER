import { describe, it, expect, beforeEach } from 'vitest';
import { safeToAutoUpdate, probeHands, holdUpdate, keepPlace, takePlace, QUIET_MS } from './autoUpdate';

const idle = { busy: {}, qrOpen: false, confirmOpen: false, promptOpen: false, activeTag: 'BODY', activeHasText: false };
describe('safeToAutoUpdate', () => {
  it('applies immediately when idle', () => { expect(safeToAutoUpdate(idle)).toBe(true); });
  it('waits while any write is in flight', () => { expect(safeToAutoUpdate({ ...idle, busy: { reconcile: true } })).toBe(false); });
  it('ignores finished busy flags', () => { expect(safeToAutoUpdate({ ...idle, busy: { reconcile: false } })).toBe(true); });
  it('waits while the scanner or a dialog is open', () => {
    expect(safeToAutoUpdate({ ...idle, qrOpen: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, confirmOpen: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, promptOpen: true })).toBe(false);
  });
  it('waits while someone has typed text in a field, but not for an empty focused field', () => {
    expect(safeToAutoUpdate({ ...idle, activeTag: 'INPUT', activeHasText: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, activeTag: 'TEXTAREA', activeHasText: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, activeTag: 'INPUT', activeHasText: false })).toBe(true);
  });
  it('waits while a file is being picked, and while half-done work is still being handled', () => {
    expect(safeToAutoUpdate({ ...idle, picking: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, inHand: true, quietMs: 1000 })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, inHand: true })).toBe(false);
    expect(safeToAutoUpdate({ ...idle, inHand: true, quietMs: QUIET_MS })).toBe(true); // left lying there: a tablet must not stay on an old version for ever
    expect(safeToAutoUpdate({ ...idle, inHand: false, quietMs: 0 })).toBe(true);
  });
});

describe('probeHands', () => {
  it('knows the file chooser is open until something is chosen, it is closed, or the page is touched again', () => {
    const f = document.createElement('input'); f.type = 'file'; document.body.append(f);
    const fire = (t: string, on: EventTarget = f) => on.dispatchEvent(new Event(t, { bubbles: true }));
    expect(probeHands().picking).toBe(false);
    for (const done of ['change', 'cancel']) {
      f.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); expect(probeHands().picking).toBe(true);
      expect(probeHands(Date.now() + QUIET_MS + 1).picking).toBe(false);
      fire(done); expect(probeHands().picking).toBe(false);
    }
    f.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); fire('pointerdown', document.body); expect(probeHands().picking).toBe(false);
    expect(probeHands(Date.now() + 5000).quietMs).toBeGreaterThanOrEqual(5000);
    f.remove();
  });
  it('a file being read holds the update until every hold is let go, once each', () => {
    const a = holdUpdate(), b = holdUpdate();
    a(); a(); expect(probeHands().picking).toBe(true);
    b(); expect(probeHands().picking).toBe(false);
  });
});

describe('the screen to come back to after an update', () => {
  beforeEach(() => sessionStorage.clear());
  it('is used once, and only right after', () => {
    keepPlace('receive'); expect(takePlace()).toBe('receive'); expect(takePlace()).toBeNull();
    keepPlace('receive'); expect(takePlace(Date.now() + 61000)).toBeNull(); expect(takePlace()).toBeNull();
    sessionStorage.setItem('opd-back', '{oops'); expect(takePlace()).toBeNull();
  });
});
