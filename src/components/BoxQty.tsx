import { useEffect, useRef, useState } from 'react';
import { digitsOnly, nf } from '../utils/format';
import { boxSum, isBoxed, joinQty, splitQty, unitSlip, type BoxParts } from '../utils/boxQty';

/**
 * How many came, asked the way it is counted: full boxes in one field, loose units in another, each with its own word inside the field, and the total under them.
 * One field that took "5" as five tablets while its + button added a whole box left people unsure which of the two they were typing.
 * `value` is always units ('' = nothing typed). A drug with no box size gets the units field alone.
 */
export function BoxQty({ value, onChange, unit, packSize, usual = 0, name = '', compact = false, total = true, autoFocus, onEnter }: {
  value: string; onChange: (units: string) => void; unit: string; packSize?: number | undefined;
  /** what this drug normally holds or is owed, to notice a number typed in the wrong field */ usual?: number;
  /** which line, for a list with several of these */ name?: string;
  /** inside a list row: no − and + */ compact?: boolean; /** the total under the fields */ total?: boolean;
  autoFocus?: boolean; onEnter?: () => void;
}) {
  const pack = isBoxed(packSize) ? packSize : undefined, of = name ? ' ' + name : '';
  const [p, setP] = useState<BoxParts>(() => splitQty(value, pack));
  // A number that came from elsewhere (cleared form, another drug) wins; one typed here keeps its two halves as they were typed.
  const shown = joinQty(p, pack) === value ? p : splitQty(value, pack);
  const now = useRef(shown); now.current = shown;
  const put = (x: BoxParts) => { setP(x); now.current = x; onChange(joinQty(x, pack)); };
  const units = parseInt(value, 10) || 0, sum = boxSum(units, pack);

  // Said once the hand rests: while "500" is being typed it is "5" for a moment.
  const slip = unitSlip(shown, pack, usual), key = slip ? slip.from + slip.qty : '';
  const [still, setStill] = useState('');
  useEffect(() => { if (!key) { setStill(''); return; } const t = window.setTimeout(() => setStill(key), 700); return () => window.clearTimeout(t); }, [key]);

  const step = (d: 1 | -1) => { const b = Math.max(0, (parseInt(now.current.boxes, 10) || 0) + d); put({ ...now.current, boxes: b ? String(b) : '' }); try { navigator.vibrate?.(8); } catch { /* not supported */ } };
  const stepOne = (d: 1 | -1) => { const v = Math.max(0, (parseInt(now.current.loose, 10) || 0) + d); put({ ...now.current, loose: v ? String(v) : '' }); };
  const hold = useRef<number[]>([]);
  const stop = () => { hold.current.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); }); hold.current = []; };
  const start = (fn: (d: 1 | -1) => void, d: 1 | -1) => { stop(); fn(d); hold.current = [window.setTimeout(() => { hold.current.push(window.setInterval(() => fnRef.current(d), 110)); }, 450)]; fnRef.current = fn; };
  const fnRef = useRef<(d: 1 | -1) => void>(step); // the repeat must call the function of the latest render, not of the one the press began in
  useEffect(() => stop, []);

  const typed = useRef(false);
  const field = (k: keyof BoxParts, word: string, label: string, first: boolean) => (
    <span className="bq-in" data-has={shown[k] !== '' ? '1' : undefined}>
      <input value={shown[k]} inputMode="numeric" enterKeyHint="done" autoComplete="off" placeholder="0" aria-label={label + of} autoFocus={first && autoFocus}
        onFocus={(e) => { const el = e.currentTarget; typed.current = false; window.setTimeout(() => { if (document.activeElement === el && !typed.current) el.select(); }, 0); }}
        onChange={(e) => { typed.current = true; put({ ...now.current, [k]: digitsOnly(e.target.value).slice(0, k === 'boxes' ? 5 : 7) }); }}
        onKeyDown={onEnter ? (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } } : undefined} />
      <i className="clip1" aria-hidden="true">{word}</i>
    </span>
  );
  const button = (fn: (d: 1 | -1) => void, d: 1 | -1, word: string, off: boolean) => (
    <button type="button" className="bq-step" aria-label={(d > 0 ? 'เพิ่ม 1 ' : 'ลด 1 ') + word + of} disabled={off} onPointerDown={(e) => { e.preventDefault(); start(fn, d); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onClick={(e) => { if (e.detail === 0) fn(d); }}>{d > 0 ? '+' : '−'}</button>
  );

  return (
    <div className="bq" role="group" aria-label={'จำนวน' + of} data-compact={compact ? '1' : undefined} data-boxed={pack ? '1' : undefined}>
      {pack ? (
        <>
          <div className="bq-row" data-k="box">
            {!compact && <span className="bq-cap"><small>กล่องละ <b>{nf(pack)}</b> {unit}</small></span>}
            {!compact && button(step, -1, 'กล่อง', !(parseInt(shown.boxes, 10) > 0))}
            {field('boxes', 'กล่อง', 'จำนวนกล่อง', true)}
            {!compact && button(step, 1, 'กล่อง', false)}
          </div>
          <div className="bq-row" data-k="loose">
            {!compact && <span className="bq-cap"><b>เศษ</b><small>ที่ไม่เต็มกล่อง</small></span>}
            {compact && <span className="bq-plus" aria-hidden="true">+</span>}
            {field('loose', unit, 'เศษ (' + unit + ')', false)}
          </div>
        </>
      ) : (
        <div className="bq-row" data-k="one">
          {!compact && button(stepOne, -1, unit, !(units > 0))}
          {field('loose', unit, 'จำนวน (' + unit + ')', true)}
          {!compact && button(stepOne, 1, unit, false)}
        </div>
      )}
      {total && pack && (
        <div className="bq-sum" role="status" data-on={units > 0 ? '1' : undefined} data-testid="qty-sum">
          <span>รวม</span><b key={units}>{nf(units)}</b><span>{unit}</span>{sum && <small>{sum}</small>}
        </div>
      )}
      {slip && still === key && (
        <div className="bq-slip" role="alert" data-testid="qty-slip">
          <span>{slip.from === 'boxes' ? <>ใส่ไว้ <b>{nf(slip.qty)} กล่อง</b> = {nf(units)} {unit} มากกว่าปกติมาก</> : <>ใส่ไว้ <b>{nf(units)} {unit}</b> ยังไม่ถึง 1 กล่อง</>}</span>
          <button type="button" onClick={() => put(slip.to)}>{slip.from === 'boxes' ? 'ที่จริงคือ ' + nf(slip.qty) + ' ' + unit : 'ที่จริงคือ ' + slip.to.boxes + ' กล่อง (' + nf(slip.qty) + ' ' + unit + ')'}</button>
        </div>
      )}
    </div>
  );
}
