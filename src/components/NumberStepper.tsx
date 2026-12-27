import { useEffect, useRef, useState } from 'react';
import { boxBreakdownLabel } from '../store/selectors';

// A short, neutral tick distinct from hapticSuccess()/hapticError() in utils/haptic.ts — this
// fires many times per press-and-hold, so it needs to read as "counting up", not as a
// success/failure signal repeated rapidly.
function hapticTick(): void {
  try { navigator.vibrate?.(8); } catch { /* unsupported — silently do nothing */ }
}

/**
 * +/- stepper flanking a numeric text input — tap for ±1 (or ±`step`), press-and-hold to repeat
 * with acceleration (starts slow, speeds up after the first second, matching how a phone's
 * native volume/stepper controls feel). The text input stays fully editable by hand too — this
 * is an addition for fast one-handed adjustment at the counter, not a replacement for typing an
 * exact number someone already knows.
 */
export function NumberStepper({ value, onChange, unit, step, min = 0, max, inputStyle, packSize, onEnter, autoFocus }: {
  /** Current value as the same raw string the rest of the app's qty fields already use
   * (digitsOnly-filtered by the caller's own setter — see setAdjQty/setRecvQty). */
  value: string;
  onChange: (v: string) => void;
  unit?: string | undefined;
  step?: number;
  min?: number;
  max?: number;
  inputStyle?: React.CSSProperties;
  /** When set (>1), the ± buttons step a whole box at a time and the field shows the compact
   * "1x60" box breakdown while unfocused — same box-primary entry as TransferScreen's cart,
   * requested for every quantity field EXCEPT คืนยา/ปรับยอด (those stay plain tablet counts,
   * since most returns aren't by the box). Typing an exact remainder by hand still works: the
   * field falls back to the plain digit value as soon as it's focused. */
  packSize?: number | undefined;
  /** Enter key on the field (e.g. the receive sheet's "เพิ่มลงใบรับ") — lets a keyboard/scanner user finish without reaching for the button. */
  onEnter?: (() => void) | undefined;
  /** Focus (and select) the number as soon as the field appears — for sheets whose main job is typing this one quantity. */
  autoFocus?: boolean | undefined;
}) {
  const [focused, setFocused] = useState(false);
  const boxed = !!packSize && packSize > 1;
  const effectiveStep = step ?? (boxed ? packSize! : 1);
  const held = useRef<{ timeout: number; interval: number } | null>(null);
  // Bug fix: a held-down repeat's setInterval callback is created ONCE, at the moment the press
  // starts, and keeps calling that same closure for the rest of the hold — but `value` is a
  // prop that changes on every tick (each bump() calls onChange(), which re-renders this
  // component with a new `value`). Without this ref, every repeat kept reading the STALE
  // `value` from the instant the press began, so `cur` never advanced past that original
  // number and the whole hold only ever incremented once no matter how long it was held —
  // confirmed live: a real ~1.1s press only moved the count by 1 instead of the expected ~8.
  const typed = useRef(false); // since this field was entered
  const valueRef = useRef(value);
  valueRef.current = value;

  const clamp = (n: number) => Math.max(min, max != null ? Math.min(max, n) : n);
  const bump = (dir: 1 | -1) => {
    const cur = parseInt(valueRef.current, 10) || 0;
    const next = clamp(cur + dir * effectiveStep);
    if (next !== cur) { onChange(String(next)); hapticTick(); }
  };

  // Bug fix (reported live): pressing + while already clamped at `max` (e.g. substock genuinely
  // has 0 left to transfer — see ScanConfirmSheet, TransferScreen's own bump()'s subQty cap)
  // silently did nothing at all — no shake, no toast, no visual change — which read as the
  // button being broken rather than "there's nothing more to add," especially since the person
  // has no other control on this sheet to check with. Disabling the button at its bound gives an
  // immediate, honest "this is why" instead of a tap that appears to do nothing.
  const curNum = parseInt(value, 10) || 0;
  const atMax = max != null && curNum >= max;
  const atMin = curNum <= min;
  const boxLabel = boxed && !focused ? boxBreakdownLabel({ packSize, unit: unit || '' }, curNum, true) : undefined;

  const startHold = (dir: 1 | -1) => {
    // Bug fix (audit finding): a second pointerdown landing on the same button before the first
    // press's pointerup/pointerleave/pointercancel ever fires (two fingers briefly on the same
    // button — realistic with gloved hands at a busy counter, or a stray double-fire from some
    // input devices) used to overwrite held.current with the new press's timers, orphaning the
    // first press's still-pending setTimeout. That orphaned timeout still fires later and starts
    // its OWN setInterval, overwriting held.current yet again — possibly AFTER a stopHold() call
    // already ran and nulled it out, leaving an interval nothing can ever clear, silently
    // bumping the value forever until the component unmounts. Clearing any in-progress hold
    // before starting a new one closes this regardless of what caused the overlap.
    stopHold();
    bump(dir);
    // First repeat after a real pause (so a normal tap never double-fires), then speeds up —
    // matches native stepper/volume-button feel instead of firing at one flat rate.
    const timeout = window.setTimeout(() => {
      const interval = window.setInterval(() => bump(dir), 90);
      held.current = { timeout, interval };
    }, 450);
    held.current = { timeout, interval: -1 };
  };
  const stopHold = () => {
    if (!held.current) return;
    window.clearTimeout(held.current.timeout);
    if (held.current.interval !== -1) window.clearInterval(held.current.interval);
    held.current = null;
  };
  // Press-and-hold shouldn't keep firing after this component unmounts (e.g. the person
  // navigates away mid-hold) or the finger drags off-button without a pointerup ever landing.
  useEffect(() => stopHold, []);

  const btnStyle = (disabled: boolean): React.CSSProperties => ({
    flex: 'none', width: 48, minHeight: 48, border: '1px solid var(--border)', background: 'var(--bg-card)',
    color: 'var(--green)', fontSize: 22, fontWeight: 700, borderRadius: 10, display: 'flex',
    alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', userSelect: 'none',
    opacity: disabled ? 0.35 : 1,
  });

  return (
    <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
      <button
        type="button"
        aria-label={'ลด' + (unit ? ' ' + unit : '') + ' ' + effectiveStep}
        disabled={atMin}
        style={btnStyle(atMin)}
        onPointerDown={(e) => { e.preventDefault(); startHold(-1); }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
      >
        −
      </button>
      <input
        value={boxLabel ?? value}
        aria-label={'จำนวน' + (unit ? ' (' + unit + ')' : '')}
        onFocus={(e) => {
          setFocused(true);
          // Select the existing number so the next keypress REPLACES it — otherwise tapping a field that already shows "10" and typing "5"
          // gave "105" and the user had to delete first (the single most repeated action on the count/receive/adjust screens). Deferred one
          // tick: a boxed field swaps its "1x60" label for the plain digits on focus, and select() must run on the final text.
          // Not when a digit came in first (a busy phone): selecting it then would let the next digit replace it, "10" becoming "0".
          const el = e.currentTarget;
          typed.current = false;
          window.setTimeout(() => { if (document.activeElement === el && !typed.current) el.select(); }, 0);
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => { typed.current = true; onChange(e.target.value); }}
        onKeyDown={onEnter ? (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } } : undefined}
        autoFocus={autoFocus}
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        style={{ flex: 1, minWidth: 0, textAlign: 'center', border: '1px solid var(--border)', borderRadius: 10, padding: 12, fontSize: boxed ? 15 : 17, fontWeight: 600, minHeight: 48, ...inputStyle }}
      />
      <button
        type="button"
        aria-label={'เพิ่ม' + (unit ? ' ' + unit : '') + ' ' + effectiveStep}
        disabled={atMax}
        style={btnStyle(atMax)}
        onPointerDown={(e) => { e.preventDefault(); startHold(1); }}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onPointerCancel={stopHold}
      >
        +
      </button>
    </div>
  );
}
