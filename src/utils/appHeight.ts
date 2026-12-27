// Sets --app-h (px) = the height the app shell fills: what the phone really shows, window.innerHeight.
// An installed app on an iPhone gets a page that is one status bar shorter than the screen (WebKit bug 313800: 894 of 956 px). Until 3.430.0 the shell was
// made screen-tall there to close the empty strip underneath. The phone never paints below the page, so that only cut the names off the bottom menu and up to
// 62 px off every sheet that opens from below — and on Android, where the system bars make up the difference, the same. The strip stays; nothing is cut.
/** An installed iPhone app whose page ends above the bottom of the screen: the strip underneath already clears the home bar (styles.css, data-strip-below). */
export function endsAboveScreen(innerH: number, screenH: number, iphoneApp: boolean, isPhoneWidth: boolean): boolean {
  const gap = screenH - innerH;
  return iphoneApp && isPhoneWidth && gap > 0 && gap <= 140;
}

export function syncAppHeight(): void {
  try {
    const iphoneApp = (navigator as { standalone?: boolean }).standalone === true; // only iOS has it; an Android page may really reach under the gesture bar
    const { height, width } = window.screen, isPortrait = window.innerHeight >= window.innerWidth;
    const screenH = isPortrait ? Math.max(height, width) : Math.min(height, width);
    const root = document.documentElement;
    root.style.setProperty('--app-h', window.innerHeight + 'px');
    root.toggleAttribute('data-strip-below', endsAboveScreen(window.innerHeight, screenH, iphoneApp, window.innerWidth < 560));
  } catch { /* keep the CSS fallback */ }
}

export function startAppHeightSync(): void {
  syncAppHeight();
  window.addEventListener('resize', syncAppHeight);
  window.addEventListener('orientationchange', () => window.setTimeout(syncAppHeight, 250));
  window.addEventListener('pageshow', syncAppHeight);
}
