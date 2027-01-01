// คืนยา screen chrome: the "today" hero with the 4-step guide, the "บันทึกคืนยาแล้ว" card, and today's most-returned drugs
// as one-tap picks. All three read today's `returns` rows that TodayReturns already loads (state.todayReturns) — no extra reads.
import { MedText } from './SameName';
import { Glyph } from './Glyph';
import { useEffect, useMemo } from 'react';
import { useApp } from '../store/AppContext';
import { nf } from '../utils/format';
import { isReversalReason, reversedIds } from '../utils/returnReasons';
import type { DrugReturnRecord, MedId } from '../types';

/** Today's live (not cancelled, not reversal) return rows. */
export function liveToday(rows: DrugReturnRecord[]): DrugReturnRecord[] {
  const cancelled = reversedIds(rows);
  return rows.filter((r) => !isReversalReason(r.reason) && !(r.id && cancelled.has(r.id)));
}

const SAVED_CARD_MS = 9000;

export const RETURN_STEPS = ['HN ผู้ป่วย', 'เลือกยา', 'จำนวน + เหตุผล', 'บันทึก'] as const;

export function ReturnsHero({ step }: { step: 1 | 2 | 3 | 4 }) {
  const { state } = useApp();
  const { value, count, patients } = useMemo(() => {
    const live = liveToday(state.todayReturns);
    return { value: Math.round(live.reduce((s, r) => s + r.value, 0)), count: live.length, patients: new Set(live.map((r) => r.hn)).size };
  }, [state.todayReturns]);
  return (
    <section className="rt-hero" data-testid="rt-hero">
      <div className="rt-hero-glow" aria-hidden="true" />
      <div className="rt-hero-top">
        <div className="rt-hero-ico" aria-hidden="true"><Glyph e="↩️" size={24} /></div>
        <div className="rt-hero-main">
          <small>คืนยาวันนี้ · นำกลับเข้าชั้นแล้ว</small>
          <div className="rt-hero-val"><b key={value} className="num-rise" data-testid="rt-hero-value">{nf(value)}</b><span>บาท</span></div>
        </div>
        <div className="rt-hero-stats">
          <span><b>{nf(count)}</b> รายการ</span>
          <span><b>{nf(patients)}</b> คน</span>
        </div>
      </div>
      <ol className="rt-steps" aria-label="ขั้นตอนการคืนยา">
        {RETURN_STEPS.map((t, i) => {
          const n = i + 1;
          const st = n < step ? 'done' : n === step ? 'now' : 'todo';
          return (
            <li key={t} data-state={st} aria-current={st === 'now' ? 'step' : undefined}>
              <span className="rt-step-dot">{st === 'done' ? '✓' : n}</span>
              <span className="rt-step-txt">{t}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** "บันทึกคืนยาแล้ว" — a big confirmation with the value just put back, and a one-tap way to keep returning for the same patient
 * (both save paths clear HN on purpose, so a finished patient can't leak into the next one; this brings it back only on request). */
export function ReturnSavedCard() {
  const { state, dismissReturnSaved } = useApp();
  const s = state.lastReturnSaved;
  // gone by itself after a few seconds, or as soon as the next patient's HN is being typed
  useEffect(() => {
    if (!s) return;
    const t = window.setTimeout(() => dismissReturnSaved(), SAVED_CARD_MS);
    return () => window.clearTimeout(t);
  }, [s, dismissReturnSaved]);
  useEffect(() => { if (s && state.adjHn.trim()) dismissReturnSaved(); }, [s, state.adjHn, dismissReturnSaved]);
  // the auto-dismiss timer dies with the screen, but lastReturnSaved is global: never bring back a card from an earlier visit
  // (its "+ คืนเพิ่ม HN เดิม" would put a long-gone patient's HN on a new return)
  if (!s || Date.now() - s.ts > SAVED_CARD_MS) return null;
  return (
    <div className="rt-saved" role="status" data-testid="return-saved" key={s.ts}>
      <span className="rt-saved-check" aria-hidden="true">
        <svg viewBox="0 0 52 52" width="40" height="40"><circle cx="26" cy="26" r="23" /><path d="M15 27 l8 8 l15 -17" /></svg>
      </span>
      <div className="rt-saved-txt">
        <b>บันทึกคืนยาแล้ว · +{nf(Math.round(s.value))} บาท</b>
        <small>HN {s.hn} · {nf(s.items)} รายการ · {s.names.slice(0, 2).join(', ')}{s.names.length > 2 ? ' …' : ''}</small>
      </div>
      <div className="rt-saved-btns">
        <button type="button" className="rt-saved-again" onClick={() => dismissReturnSaved(true)}>+ คืนเพิ่ม HN เดิม</button>
        <button type="button" className="rt-saved-x" aria-label="ปิด" onClick={() => dismissReturnSaved()}>×</button>
      </div>
    </div>
  );
}

/** Today's most-returned drugs as one-tap picks — the same few drugs come back again and again in a day. */
export function FrequentReturnPicks({ onPick }: { onPick: (id: MedId) => void }) {
  const { state } = useApp();
  const picks = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of liveToday(state.todayReturns)) n.set(r.medId, (n.get(r.medId) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])
      .map(([id, times]) => ({ m: state.meds.find((x) => x.id === id && x.active), times }))
      .filter((x): x is { m: NonNullable<typeof x.m>; times: number } => !!x.m)
      .slice(0, 6);
  }, [state.todayReturns, state.meds]);
  if (picks.length === 0) return null;
  return (
    <div className="rt-picks" data-testid="frequent-returns" role="group" aria-label="ยาที่คืนบ่อยวันนี้">
      <div className="rt-rg-h"><span aria-hidden="true">⚡</span> คืนบ่อยวันนี้ — แตะเลือกได้เลย</div>
      <div className="rt-picks-row">
        {picks.map(({ m, times }) => (
          <button key={m.id} type="button" className="rt-pick" onClick={() => onPick(m.id)}>
            <span className="rt-pick-name"><MedText m={m} /></span>
            <span className="rt-pick-n">×{nf(times)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
