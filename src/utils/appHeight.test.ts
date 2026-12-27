import { afterEach, describe, expect, it, vi } from 'vitest';
import { endsAboveScreen, syncAppHeight } from './appHeight';

describe('endsAboveScreen', () => {
  it('knows the installed app whose page is one status bar short', () => {
    expect(endsAboveScreen(894, 956, true, true)).toBe(true); // iPhone, WebKit bug 313800
    expect(endsAboveScreen(956, 956, true, true)).toBe(false);
  });
  it('leaves browser tabs, tablets and split view alone', () => {
    expect(endsAboveScreen(700, 852, false, true)).toBe(false);
    expect(endsAboveScreen(900, 1000, true, false)).toBe(false);
    expect(endsAboveScreen(400, 852, true, true)).toBe(false);
  });
});

describe('syncAppHeight', () => {
  afterEach(() => { vi.unstubAllGlobals(); delete (navigator as { standalone?: boolean }).standalone; document.documentElement.removeAttribute('data-strip-below'); document.documentElement.style.removeProperty('--app-h'); });
  it('never makes the app taller than what the phone shows (the bottom menu lost its names)', () => {
    vi.stubGlobal('innerHeight', 894); vi.stubGlobal('innerWidth', 440); vi.stubGlobal('screen', { height: 956, width: 440 });
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    syncAppHeight();
    expect(document.documentElement.style.getPropertyValue('--app-h')).toBe('894px');
    expect(document.documentElement.hasAttribute('data-strip-below')).toBe(true);
  });
});
