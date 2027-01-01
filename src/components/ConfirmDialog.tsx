import { useBackClose } from '../utils/backStack';
import { Glyph } from './Glyph';
import { readDialogText } from '../utils/dialogText';
import { useEffect, useRef, useState } from 'react';
import { useChrome } from '../store/AppContext';
import type { SaveReview } from '../types';
import { SaveReviewBody } from './SaveReviewBody';

/** In-app replacement for window.confirm() — rendered once, globally, in App.tsx. See
 * confirmAsync()/respondConfirm() in AppContext.tsx and confirmDialog's doc comment in
 * types.ts for why this exists: the native browser confirm() can silently no-op inside some
 * embedded WebView/PWA contexts, which reads to the person tapping a button as "nothing
 * happened" with no error anywhere to diagnose. A real rendered dialog can't do that — if this
 * component is on screen, the person sees it.
 *
 * Same "closes gracefully, not just vanishes" fix Toast.tsx got — this used to hard-cut the
 * instant respondConfirm() ran, so even the button you just tapped disappeared mid-frame
 * instead of visibly responding to the tap. Keeps rendering one more beat with an exit
 * animation instead. */
export default function ConfirmDialog() {
  // Bug fix (audit finding — performance): reads the narrower chrome-only context instead of
  // useApp() — this always-mounted component only ever needs confirmDialog/respondConfirm, so
  // subscribing to the whole app context used to re-render it on every unrelated state change
  // anywhere in the app, the exact same gap Toast.tsx was already fixed for. See ChromeCtx's own
  // doc comment in AppContext.tsx.
  const { confirmDialog, respondConfirm } = useChrome();
  const [shown, setShown] = useState<{ message: string; options?: string[] | undefined; review?: SaveReview | undefined; exiting: boolean } | null>(null);
  const exitTimer = useRef<number>();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Bug fix (audit finding — accessibility): same focus-restore BottomSheet.tsx already has —
  // whoever tapped/keyboard-activated the button that opened this dialog had focus silently
  // dropped to <body> on close, so a keyboard/switch-device user had to restart tabbing from the
  // top of the page instead of picking up where they left off. This dialog guards the app's most
  // consequential actions (ยืนยันลบถาวร, ปิดใช้งานบัญชี, ...), so the gap mattered more here than
  // on a cosmetic surface.
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    window.clearTimeout(exitTimer.current);
    if (confirmDialog) {
      if (!cardRef.current?.contains(document.activeElement)) triggerRef.current = document.activeElement; // the second of two questions in a row opens from the first: focus still goes back to the button that began it
      setShown({ message: confirmDialog.message, options: confirmDialog.options, review: confirmDialog.review, exiting: false });
    } else {
      setShown((s) => (s ? { ...s, exiting: true } : s));
      exitTimer.current = window.setTimeout(() => setShown(null), 180);
      if (triggerRef.current instanceof HTMLElement) triggerRef.current.focus();
      triggerRef.current = null;
    }
    return () => window.clearTimeout(exitTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmDialog]);

  // Bug fix (audit finding — accessibility): moves focus onto "ยกเลิก" (the safe default
  // action) once the dialog is actually in the DOM — without this, focus stayed on the trigger
  // button behind the now-visible dialog, so the next Tab press from a keyboard/switch device
  // landed on whatever was next in the SCREEN behind it, not in the dialog in front of it.
  // Deliberately depends on `shown.exiting` (the LOCAL state that actually gates whether the
  // dialog's own DOM/cancelRef exists), not `state.confirmDialog` — that object flips truthy one
  // render BEFORE `setShown` above has run, so an effect keyed off it fires while `shown` (and
  // therefore cancelRef.current) is still null, silently doing nothing.
  useEffect(() => {
    if (shown && !shown.exiting) cancelRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown?.exiting, shown?.message]);

  // Same reasoning as PromptDialog.tsx — backdrop tap and ยกเลิก already cancel; Escape from a
  // physical keyboard or accessibility switch device had no way to do the same.
  //
  // Bug fix (audit finding — accessibility, focus trap): same gap BottomSheet.tsx already
  // closed — Tab/Shift+Tab used to walk straight out of this dialog into the (supposedly inert)
  // screen behind it, since nothing here constrained focus to the dialog's own two buttons.
  useBackClose(!!confirmDialog, () => respondConfirm(false));
  useEffect(() => {
    if (!confirmDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { respondConfirm(false); return; }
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
  }, [confirmDialog, respondConfirm]);

  if (!shown) return null;
  const text = readDialogText(shown.message), review = shown.review;
  if (review) text.tone = review.stop ? 'stop' : review.warn?.length ? 'warn' : 'ask';
  // ⛔ / irreversible: the filled button is the one that goes back. Both buttons stay where they always are, only the emphasis moves — a hurried
  // tap on "the coloured one" then cancels instead of confirming (a real substock-into-shelf count was confirmed straight past this warning).
  const stop = text.tone === 'stop';
  return (
    <div
      style={{
        position: 'absolute', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 40,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        animation: shown.exiting ? 'backdropOut .18s var(--ease) both' : 'backdropIn .18s var(--ease-out)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) respondConfirm(false); }}
    >
      <div
        ref={cardRef}
        className={'card dlg' + (review ? ' dlg--review' : '')}
        data-tone={text.tone}
        role="alertdialog"
        aria-modal="true"
        aria-describedby="confirm-dialog-message"
        style={{ animation: shown.exiting ? 'popOut .18s var(--ease) both' : 'pop .2s var(--ease-out) both' }}
      >
        {!review && <div className="dlg-ico" aria-hidden="true"><Glyph e={text.tone === 'ask' ? 'help' : 'warn'} size={26} /></div>}
        {review ? <div id="confirm-dialog-message" className="dlg-text"><SaveReviewBody r={review} live={!shown.exiting} /></div> : <div id="confirm-dialog-message" className="dlg-text">
          <div className={'dlg-title' + (text.title.length > 90 ? ' dlg-title--long' : '')}>{text.title}</div>
          {text.body.length > 0 && (
            <div className="dlg-body">
              {text.body.map((l, i) => <div key={i} className={l.kind === 'bullet' ? 'dlg-bullet' : undefined}>{l.text}</div>)}
            </div>
          )}
        </div>}
        {/* A question with answers of its own: none of them stands out, because none is the usual one. */}
        {shown.options?.map((o, i) => (
          <button key={o} type="button" onClick={() => respondConfirm(i)} className="btn-outline" style={{ width: '100%', padding: '10px 12px', marginBottom: 8, borderRadius: 13, fontSize: 14.5, fontWeight: 700, minHeight: 50 }}>{o}</button>
        ))}
        {review?.also && <button type="button" data-testid="review-also" className="btn-outline" onClick={(e) => { if (e.detail > 1) return; review.also!.pick(); respondConfirm(true); }} style={{ width: '100%', padding: '10px 12px', marginBottom: 8, borderRadius: 13, fontSize: 14, fontWeight: 700, minHeight: 48, lineHeight: 1.35 }}>{review.also.label}</button>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            ref={cancelRef}
            onClick={() => respondConfirm(false)}
            className={stop ? 'btn-primary' : 'btn-outline'}
            style={{ flex: 1, padding: 12, borderRadius: 13, fontSize: 14.5, fontWeight: 700, minHeight: 50 }}
          >
            {review ? 'กลับไปแก้' : 'ยกเลิก'}
          </button>
          {!shown.options && <button
            onClick={(e) => { if (review && e.detail > 1) return; respondConfirm(true); }} // the second tap of a double tap on the save button must not answer the question it has just opened
            data-testid={review ? 'review-yes' : undefined}
            className={stop ? 'btn-danger' : 'btn-primary'}
            style={{ flex: review ? 1.7 : 1, padding: 12, borderRadius: 13, fontSize: 14.5, fontWeight: 700, minHeight: 50 }}
          >
            {review ? review.yes : 'ยืนยัน'}
          </button>}
        </div>
      </div>
    </div>
  );
}
