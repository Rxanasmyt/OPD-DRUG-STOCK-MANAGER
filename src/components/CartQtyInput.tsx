import { useState } from 'react';
import { boxBreakdownLabel } from '../store/selectors';
import { boxBreakdown } from './Qty';
import { digitsOnly } from '../utils/format';

// Real-world request: "กด + แล้วยังขึ้นเป็นจำนวนเม็ด ไม่ใช่จำนวนกล่องที่เราคุยกันไว้" — the cart
// qty field (between the −/+ buttons) always showed the raw tablet total, even for a box-only
// med whose whole point was to think in boxes. Shows the compact "NxSIZE[+remainder]" form
// (boxBreakdownLabel, compact mode — no spaces/unit word, fits this narrow field) while the field
// ISN'T focused, so every tap of +/- immediately reads back as boxes; switches to the plain raw
// number the moment someone taps in to type a value by hand (that compact string isn't itself
// parseable back into a number), and back to the box label on blur. A non-boxed med (no
// packSize) just shows the plain number always — nothing to translate into boxes for.
export function CartQtyInput({ med, value, onChange }: { med: { packSize?: number | undefined; unit: string; name: string }; value: number; onChange: (v: string) => void }) {
  const [focused, setFocused] = useState(false);
  const boxed = !!med.packSize && med.packSize > 1;
  const label = boxed && !focused ? boxBreakdownLabel(med, value, true) : undefined;
  // While typing a raw number into a boxed med, say what it comes to in boxes ("= 3 กล่อง + 20 เม็ด") — a floating note, so nothing below it moves
  const typedBoxes = boxed && focused && value > 0 ? boxBreakdown(value, med.packSize, med.unit) : null;
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <input
        value={label ?? (value || '')}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(digitsOnly(e.target.value))}
        inputMode="numeric"
        aria-label={'จำนวน ' + med.name}
        enterKeyHint="done"
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); /* closes the phone keypad, stays on the list */ }}
        // Bug fix (mobile fit): under 16px, iOS Safari zooms the whole page in on focus — this is
        // the highest-traffic numeric field on the busiest screen in the app (walking the shelf,
        // bumping cart quantities item by item).
        style={{ width: boxed ? 80 : 62, height: 44, textAlign: 'center', background: 'var(--bg-card)', color: 'var(--ink)', border: '1px solid var(--border)', borderRadius: 10, fontSize: boxed ? 14 : 16, fontWeight: 600 }}
      />
      {typedBoxes && (
        <span data-testid="typed-boxes" role="status" style={{ position: 'absolute', top: '100%', right: 0, marginTop: 2, zIndex: 5, whiteSpace: 'nowrap', fontSize: 11, fontWeight: 700, color: 'var(--green)', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, padding: '2px 8px', boxShadow: '0 4px 12px -6px rgba(0,0,0,.35)' }}>
          = {typedBoxes}
        </span>
      )}
    </span>
  );
}
