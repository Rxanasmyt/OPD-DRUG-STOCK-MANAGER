import { useMemo } from 'react';
import { useApp } from '../store/AppContext';
import { cleanLender, knownLenders } from '../utils/loans';
import type { RecvKind } from '../types';

const KINDS: readonly (readonly [RecvKind, string, string])[] = [
  ['ok', 'ผ่านตรวจรับแล้ว', 'ของจากคลังที่ตรวจรับเรียบร้อย ไม่ต้องตามอะไรอีก'],
  ['wait', 'ยังไม่ผ่านตรวจรับ', 'คลังจ่ายมาก่อน แอปจดไว้จนกว่าใบจริงจะมา'],
  ['loan', 'ยืมจาก รพ.อื่น', 'แอปจดไว้จนกว่าจะคืน ไม่นับว่าคลังส่งของแล้ว'],
];

/** The hospital that lent the goods: typed once, then picked from the names used before. */
export function LenderField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { state } = useApp();
  const known = useMemo(() => knownLenders(state.advances, state.txs).slice(0, 4), [state.advances, state.txs]), clean = cleanLender(value);
  return (
    <div className="rk-lender">
      <label><span>ชื่อโรงพยาบาลที่ให้ยืม</span><input value={value} maxLength={60} placeholder="เช่น รพ.ใกล้เคียง" data-testid="recv-lender" onChange={(e) => onChange(e.target.value)} /></label>
      {known.length > 0 && <div className="rk-known" role="group" aria-label="โรงพยาบาลที่เคยยืม">{known.map((n) => <button key={n} type="button" aria-pressed={clean === n} onClick={() => onChange(n)}>{n}</button>)}</div>}
    </div>
  );
}

/** What kind of receipt the typed lines are. Nothing is chosen beforehand: a wrong answer here would hide goods that still wait for something. */
export function RecvKindPick() {
  const { state, setRecvKind, setRecvLender } = useApp();
  return (
    <fieldset className="card rk" data-testid="recv-kind" data-open={state.recvKind ? undefined : '1'}>
      <legend>ประเภทการรับเข้า</legend>
      {KINDS.map(([k, t, d]) => (
        <label key={k} data-on={state.recvKind === k ? '1' : undefined}>
          <input type="radio" name="recv-kind" value={k} data-testid={'recv-kind-' + k} checked={state.recvKind === k} onChange={() => setRecvKind(k)} />
          <span><b>{t}</b><small>{d}</small></span>
        </label>
      ))}
      {state.recvKind === 'loan' && <LenderField value={state.recvLender} onChange={setRecvLender} />}
    </fieldset>
  );
}
