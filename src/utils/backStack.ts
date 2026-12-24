import { useEffect, useRef } from 'react';

// The phone's Back button (and the browser's, and the swipe) against two things at once: the screens in state.navStack and whatever lies on top of them —
// sheets, dialogs, the scanner, the manual. Before this, only screens were known: Back with a receive sheet open left the page and dropped the lot, expiry
// and quantity just typed; on หน้าหลัก it left the app altogether.
//
// The browser history is kept exactly `screens + open overlays` entries deep. Everything that changes that number only says so; one sync() afterwards adds
// or removes entries, so "close the sheet and open the card" in one tap is no history traffic at all. A removal is asynchronous in the browser, so no
// other change is made until its popstate has arrived.
type Close = () => void;
let screens = 0;
let entries = 0;
let removing = false;
let timer = 0;
let watchdog = 0;
const overlays: Close[] = [];

function sync() {
  timer = 0;
  if (removing) return; // its popstate calls again
  const want = screens + overlays.length;
  while (entries < want) { history.pushState({ opdNav: true }, ''); entries++; }
  if (entries > want) {
    removing = true;
    const n = entries - want;
    entries = want;
    history.go(-n);
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(() => { removing = false; later(); }, 1000); // a browser that never answers must not freeze Back for good
  }
}
function later() { if (!timer) timer = window.setTimeout(sync, 0); }

export function setScreenDepth(n: number) { if (n !== screens) { screens = n; later(); } }

/** Call on every popstate. `goBack` pops one screen; it is not called when Back closed something on top instead. */
export function handlePop(goBack: () => void) {
  if (removing) { removing = false; window.clearTimeout(watchdog); later(); return; }
  if (entries === 0) return;
  entries--;
  const top = overlays[overlays.length - 1];
  if (top) top(); // may refuse or ask first ("ข้อมูลยังไม่ได้บันทึก"): sync() then puts its entry back
  else if (screens > 0) { screens--; goBack(); }
  later();
}

/** While `open`, Back closes this instead of leaving the screen — the newest one first. */
export function useBackClose(open: boolean, onClose: Close) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const me = () => close.current();
    overlays.push(me);
    later();
    return () => { overlays.splice(overlays.indexOf(me), 1); later(); };
  }, [open]);
}
