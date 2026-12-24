import { useBackClose } from '../utils/backStack';
import { useEffect, useRef, useState } from 'react';
import { useChrome } from '../store/AppContext';

/** In-app replacement for window.prompt() — rendered once, globally, in App.tsx. Same
 * reasoning as ConfirmDialog.tsx: the native browser prompt() can silently no-op inside some
 * embedded WebView/PWA contexts. See promptAsync()/respondPrompt() in AppContext.tsx.
 *
 * Same "closes gracefully, not just vanishes" fix ConfirmDialog.tsx/Toast.tsx got — see
 * ConfirmDialog's own doc comment for why. */
export default function PromptDialog() {
  // Bug fix (audit finding — performance): reads the narrower chrome-only context instead of
  // useApp() — this always-mounted component only ever needs promptDialog/respondPrompt, so
  // subscribing to the whole app context used to re-render it on every unrelated state change
  // anywhere in the app, the exact same gap Toast.tsx was already fixed for. See ChromeCtx's own
  // doc comment in AppContext.tsx.
  const { promptDialog, respondPrompt } = useChrome();
  const [value, setValue] = useState('');
  const [shown, setShown] = useState<{ message: string; exiting: boolean } | null>(null);
  const exitTimer = useRef<number>();
  const cardRef = useRef<HTMLDivElement>(null);
  // Bug fix (audit finding — accessibility): same focus-restore BottomSheet.tsx already has —
  // see ConfirmDialog.tsx's identical fix for the full reasoning.
  const triggerRef = useRef<Element | null>(null);

  // Reset the draft text each time a new prompt is opened, not just on mount — this component
  // stays mounted for the app's whole lifetime (App.tsx renders it unconditionally), so a
  // leftover value from a previous prompt would otherwise bleed into the next one.
  useEffect(() => {
    if (promptDialog) setValue('');
  }, [promptDialog]);

  useEffect(() => {
    window.clearTimeout(exitTimer.current);
    if (promptDialog) {
      triggerRef.current = document.activeElement;
      setShown({ message: promptDialog.message, exiting: false });
    } else {
      setShown((s) => (s ? { ...s, exiting: true } : s));
      exitTimer.current = window.setTimeout(() => setShown(null), 180);
      if (triggerRef.current instanceof HTMLElement) triggerRef.current.focus();
      triggerRef.current = null;
    }
    return () => window.clearTimeout(exitTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptDialog]);

  // Every other dismiss path (backdrop tap, ✕/ยกเลิก) already cancels the prompt — a physical
  // Escape key (common on tablets paired with a keyboard, or accessibility switch devices that
  // map a switch to Escape) had no way to do the same thing.
  //
  // Bug fix (audit finding — accessibility, focus trap): same gap BottomSheet.tsx already
  // closed — Tab/Shift+Tab used to walk straight out of this dialog into the (supposedly inert)
  // screen behind it, since nothing here constrained focus to the dialog's own input/buttons.
  useBackClose(!!promptDialog, () => respondPrompt(null));
  useEffect(() => {
    if (!promptDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { respondPrompt(null); return; }
      if (e.key !== 'Tab' || !cardRef.current) return;
      const focusable = cardRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [promptDialog, respondPrompt]);

  if (!shown) return null;
  return (
    <div
      style={{
        position: 'absolute', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 40,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        animation: shown.exiting ? 'backdropOut .18s var(--ease) both' : 'backdropIn .18s var(--ease-out)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) respondPrompt(null); }}
    >
      <div
        ref={cardRef}
        className="card dlg"
        role="dialog"
        aria-modal="true"
        aria-describedby="prompt-dialog-message"
        style={{ animation: shown.exiting ? 'popOut .18s var(--ease) both' : 'pop .2s var(--ease-out) both' }}
      >
        <div id="prompt-dialog-message" style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.6, whiteSpace: 'pre-line', marginBottom: 12 }}>
          {shown.message}
        </div>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') respondPrompt(value); }}
          // Bug fix (mobile fit): under 16px, iOS Safari zooms the whole page in the instant
          // this field gets focus — this dialog is shared by every "type a value" prompt in
          // the app, so the zoom hit whichever screen happened to be showing behind it.
          style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', borderRadius: 10, padding: '11px 12px', fontSize: 16, minHeight: 44, marginBottom: 16 }}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => respondPrompt(null)}
            className="btn-outline"
            style={{ flex: 1, padding: 12, borderRadius: 13, fontSize: 14.5, fontWeight: 700, minHeight: 50 }}
          >
            ยกเลิก
          </button>
          <button
            onClick={() => respondPrompt(value)}
            className="btn-primary"
            style={{ flex: 1, padding: 12, borderRadius: 13, fontSize: 14.5, fontWeight: 700, minHeight: 50 }}
          >
            ยืนยัน
          </button>
        </div>
      </div>
    </div>
  );
}
