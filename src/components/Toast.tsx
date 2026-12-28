import { useEffect, useRef, useState } from 'react';
import { useChrome } from '../store/AppContext';

/**
 * Bug fix (polish): a toast used to just vanish — state.toast flips to null and React removes
 * the DOM node in the same tick, so there was no way to animate an exit no matter how nice
 * toastIn looked going the other way. Keeps rendering the last message for one more beat with
 * an exit animation instead of an abrupt cut, mirroring the same "enters AND leaves gracefully"
 * treatment every other transient surface in the app (dialogs, sheets) already gets.
 */
type Tone = 'ok' | 'warn' | 'err' | 'info';
const TONE_ICON: Record<Tone, string> = { ok: '✓', warn: '!', err: '✕', info: 'i' };
/** Reads the tone off the message itself (every toast in the app is a plain Thai sentence): failures first, then "do this first"
 * hints, then confirmations. Anything else is neutral. */
export function toastTone(t: string): Tone {
  if (/ไม่สำเร็จ|ผิดพลาด|ล้มเหลว|ไม่ได้|error|failed/i.test(t)) return 'err';
  if (/^(ต้อง|กรุณา|⚠)/.test(t)) return 'warn';
  // "…ไปแล้ว" and "แล้วค่อย…" also stand in sentences that say why nothing was done: no tick on those
  if (/ถูกลบออก|เหลือไม่พอสำหรับ|ไม่ให้เปิด|ค้างอยู่|เปลี่ยนไปแล้ว|ถูกหักไปแล้ว|ถูกปิดใช้งาน|ไม่มียอด|ไปก่อนแล้ว|^กำลังอ่าน|^อีกเครื่องกำลัง/.test(t)) return 'warn';
  // a finished action ("…แล้ว") stays a confirmation even when it goes on with advice ("— ปรับได้ก่อนยืนยัน")
  if (/แล้ว|สำเร็จ|เรียบร้อย/.test(t)) return 'ok';
  if (/ก่อน|เตือน|เกิน|ยังไม่/.test(t)) return 'warn';
  return 'info';
}

/** Distance from the bottom of the app to just above whichever bar is docked there now, 0 when none is. Checked again shortly after: the action that shows the
 * toast is often the one that brings the bar in. */
function useDockedBar(text: string | undefined): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    if (!text) return;
    const measure = () => {
      const shell = document.querySelector('.app-shell')?.getBoundingClientRect();
      if (!shell) return;
      let top = shell.bottom;
      document.querySelectorAll('.tf-bar, .count-bar, .rt-bar, .rcv-stick, .rc-commit').forEach((el) => { const r = el.getBoundingClientRect(); if (r.height > 0 && r.top < shell.bottom && r.bottom > shell.bottom - 190) top = Math.min(top, r.top); });
      setLift(top < shell.bottom ? Math.round(shell.bottom - top + 8) : 0);
    };
    measure();
    const ts = [80, 420].map((ms) => window.setTimeout(measure, ms));
    return () => ts.forEach((t) => window.clearTimeout(t));
  }, [text]);
  return lift;
}

export default function Toast() {
  // Bug fix (audit finding — performance): reads the narrower chrome-only context instead of
  // useApp() — this always-mounted component only ever needs `toast`, so subscribing to the
  // whole app context used to re-render it on every unrelated state change anywhere in the app
  // (a keystroke in a search box, a cart qty bump) even though nothing it renders changed. See
  // ChromeCtx's own doc comment in AppContext.tsx.
  const { toast } = useChrome();
  const [shown, setShown] = useState<{ text: string; exiting: boolean } | null>(null);
  const exitTimer = useRef<number>();

  useEffect(() => {
    window.clearTimeout(exitTimer.current);
    if (toast) {
      setShown({ text: toast, exiting: false });
    } else {
      setShown((s) => (s ? { ...s, exiting: true } : s));
      exitTimer.current = window.setTimeout(() => setShown(null), 220);
    }
    return () => window.clearTimeout(exitTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  // A docked action bar (the refill cart, "save every count") stays readable: the toast sits on top of it, not over its buttons.
  const lift = useDockedBar(shown?.text);
  if (!shown) return null;
  const tone = toastTone(shown.text);
  return (
    <div
      role="status"
      aria-live="polite"
      className="toast"
      data-tone={tone}
      style={{
        position: 'absolute', left: 14, right: 14, bottom: Math.max(78, lift), ['--toast-lift' as string]: lift + 'px', transition: 'bottom .2s var(--ease-out)',
        zIndex: 30, animation: shown.exiting ? 'toastOut .2s var(--ease) both' : 'toastIn .38s var(--ease-spring)',
        // Bug fix (real flow friction): this toast has no interactive element of its own — it's
        // pure feedback text — but without this it still captured taps in its own screen region
        // like any other element would. On TransferScreen (the single most-used screen in the
        // app) that region overlaps the sticky "ตรวจสอบ →" confirm button, and several actions
        // that lead straight into wanting to tap that button (fillAll/fillUrgent/clearCart) also
        // fire a toast right beforehand — swallowing the very next tap for up to 2.6s with no
        // visible reason why. Letting taps pass through to whatever's underneath costs nothing
        // here since there's nothing in this toast to tap.
        pointerEvents: 'none',
      }}
    >
      <span className="toast-ico" aria-hidden="true">{TONE_ICON[tone]}</span>
      <span className="toast-txt">{shown.text}</span>
    </div>
  );
}
