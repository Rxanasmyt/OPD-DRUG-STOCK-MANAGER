// Presentational pieces of the guided HOSxP flow: a 4-step stepper, one status card that says in a single
// glance whether the file is ready to deduct, a progress bar for the (deliberately one-by-one) commit, and
// a persistent result card with an undo button. No data logic lives here. Styles: `.rc-*` in styles.css.
import { MedText } from '../components/SameName';
import { useState, type ReactNode } from 'react';
import type { HosxpLeftOut, ReconcileResult } from '../types';
import { COUNT_GOAL } from '../store/selectors';
import { Glyph, iconText } from '../components/Glyph';
import { nf, thRangeLabelIso } from '../utils/format';
import { useStalled } from '../utils/useStalled';

export const STEPS = ['แนบไฟล์', 'แก้รายการ', 'ตรวจสรุป', 'ตัดยอด'] as const;

/** Finished steps are tappable = "go back": 1 discards the file (with confirmation), 2/3 jump to that part without losing anything. */
export function ReconcileStepper({ step, onStep }: { step: 1 | 2 | 3 | 4; onStep?: (n: number) => void }) {
  return (
    <ol data-testid="reconcile-stepper" className="rc-steps" aria-label="ขั้นตอนการตัดยอด">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const cur = n === step;
        return (
          <li key={label} className="rc-step" data-done={done ? '1' : '0'} data-cur={cur ? '1' : '0'} aria-current={cur ? 'step' : undefined}>
            {done && onStep ? (
              <button type="button" onClick={() => onStep(n)} aria-label={'กลับไปขั้นที่ ' + n + ' ' + label} style={{ border: 0, background: 'transparent', padding: 0, width: '100%', minHeight: 44, cursor: 'pointer' }}>
                <div className="rc-dot">✓</div>
                <div className="rc-step-label">{n}. {label}</div>
              </button>
            ) : (
              <>
                <div className="rc-dot">{done ? '✓' : n}</div>
                <div className="rc-step-label">{n}. {label}</div>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export interface SumLine {
  key: string; label: string; rows: number; units: number; tone: 'cut' | 'done' | 'left' | 'todo';
  /** the lines behind the figure, with the reason, opened by a tap */
  items?: { name: string; qty: number; why?: string }[]; testid?: string;
}

/** Everything in the file = what is deducted + what is not, and why. The one place that proves no line was dropped: the lines must add up to the file. */
export function FileSum({ rows, units, lines }: { rows: number; units: number; lines: SumLine[] }) {
  const [open, setOpen] = useState('');
  const shown = lines.filter((l) => l.rows > 0);
  const adds = shown.reduce((n, l) => n + l.rows, 0) === rows && Math.abs(shown.reduce((n, l) => n + l.units, 0) - units) < 0.5;
  return (
    <div className="rc-sum" data-testid="file-sum" data-adds={adds ? '1' : '0'}>
      <div className="rc-sum-row rc-sum-all"><span>ในไฟล์</span><b>{nf(rows)}</b><i>รายการ</i><em>{nf(units)} หน่วย</em></div>
      {shown.map((l) => (
        <div key={l.key} data-testid={l.testid}>
          {l.items?.length ? (
            <button type="button" className="rc-sum-row" data-tone={l.tone} aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? '' : l.key)}>
              <span>{l.label} <u>{open === l.key ? 'ซ่อน' : 'ดูรายชื่อ'}</u></span><b>{nf(l.rows)}</b><i>รายการ</i><em>{nf(l.units)} หน่วย</em>
            </button>
          ) : (
            <div className="rc-sum-row" data-tone={l.tone}><span>{l.label}</span><b>{nf(l.rows)}</b><i>รายการ</i><em>{nf(l.units)} หน่วย</em></div>
          )}
          {open === l.key && l.items && <ul className="rc-sum-list">{l.items.map((x, k) => <li key={k}><span>{x.name}{x.why ? <small>{x.why}</small> : null}</span><b>{nf(x.qty)}</b></li>)}</ul>}
        </div>
      ))}
      {!adds && <div className="rc-sum-bad" role="alert">ยอดรวมไม่ลงตัวกับไฟล์ — อย่าเพิ่งตัดยอด แจ้งผู้ดูแลระบบ</div>}
    </div>
  );
}
export const LEFT_OUT_WHY: Record<HosxpLeftOut['why'], string> = { inactive: 'ปิดใช้งานในแอป', ignored: 'ตั้งไว้ว่าไม่ตามสต็อก', unregistered: 'ไม่มียานี้ในแอป', skipped: 'กดข้าม' };

/** Ready or not, for which day, and whether the file adds up — one card, so nothing else on the screen has to say it again. */
export function ReconcileStatusCard({ needDecision, ready, onGoFix, date, unusualPending = 0, cutting = false, dateBlocked = false, dateTitle, warnings, children }: {
  needDecision: number; unusualPending?: number; cutting?: boolean; dateBlocked?: boolean;
  /** what is wrong with the days, when it can be said more exactly than "confirm the date" */ dateTitle?: string | undefined;
  ready: boolean; onGoFix: () => void;
  /** the days the file is deducted for, with its own "แก้วันที่" */ date: ReactNode;
  /** what makes the file doubtful (see hosxpReadWarnings) */ warnings: string[];
  /** <FileSum> and the details */ children: ReactNode;
}) {
  const title = cutting ? 'กำลังตัดยอด — รอสักครู่' : ready ? 'พร้อมตัดยอด'
    : dateBlocked ? dateTitle ?? 'ยืนยันวันที่ของไฟล์ก่อน'
      : needDecision > 0 ? 'ต้องตัดสินใจอีก ' + nf(needDecision + unusualPending) + ' รายการ'
        : unusualPending > 0 ? 'ยืนยันตัวเลขที่สูงผิดปกติ ' + nf(unusualPending) + ' รายการ'
          : 'ยังตัดยอดไม่ได้ — ตรวจช่วงวันที่';
  return (
    <div data-testid="reconcile-status" data-ready={ready ? '1' : '0'} className="rc-status">
      <div className="rc-status-head" role="status">
        <div className="rc-status-icon" aria-hidden="true">{cutting ? '…' : ready ? '✓' : '!'}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rc-status-title">{title}</div>
          <div className="rc-status-date">{date}</div>
        </div>
        {!ready && !dateBlocked && (needDecision > 0 || unusualPending > 0) && <button type="button" className="rc-status-link" onClick={onGoFix}>ไปแก้ ↓</button>}
      </div>
      <div className="rc-status-body">
        {warnings.length > 0 && <div className="rc-warn" role="alert" data-testid="file-warnings">{warnings.map((w) => <div key={w}>{iconText('⚠ ')}{w}</div>)}<small>เทียบกับรายงานใน HOSxP ก่อนตัดยอด หรือดึงไฟล์ใหม่</small></div>}
        {children}
      </div>
    </div>
  );
}

export function ReconcileProgress({ done, total, undo = false }: { done: number; total: number; undo?: boolean }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0, slow = useStalled(done < total, done);
  return (
    <div data-testid="reconcile-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} style={{ marginBottom: 10 }}>
      <div className="rc-progress-track"><div className="rc-progress-fill" style={{ width: pct + '%' }} /></div>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 5, textAlign: 'center' }}>{undo ? 'กำลังย้อนการตัดยอด — ย้อนแล้ว ' : 'กำลังตัดยอด — ตัดแล้ว '}{nf(done)}/{nf(total)} รายการ · {slow ? 'รอสัญญาณเน็ต แอปทำต่อให้เอง' : 'อย่าปิดหน้านี้'}</div>
    </div>
  );
}

/** The drugs this file dispensed beyond what the app had on the shelf — the moment their shelf number is proved wrong is the moment to count them, so each
 *  row leads straight to its count box, and the whole lot prints as one walking sheet. It used to be a paragraph of text with nothing to press. */
export function ShortfallList({ result, countedAt, onCount, onPrint, onWalk, pairs, onCountSub }: {
  result: ReconcileResult; countedAt: (medId: string) => number; /** one drug; `todo` = everything still to count, so the walk can go on from it */ onCount: (medId: string, todo: string[]) => void;
  onPrint: (medIds: string[]) => void;
  /** the ones still to count, worst first: "นับทีละตัว" right here (one "นับ" at a time meant leaving this screen and coming back for each of them) */ onWalk?: (medIds: string[]) => void;
  /** counted drugs whose substock should be counted next (see subToPairCount) */
  pairs?: ReadonlySet<string>; onCountSub?: (medId: string) => void;
}) {
  const [all, setAll] = useState(false);
  const one = new Map<string, ReconcileResult['entries'][number]>(); // a drug the file names twice is one shelf to count
  for (const e of result.entries) if (!e.counted) { const x = one.get(e.medId); one.set(e.medId, x ? { ...x, reported: x.reported + e.reported, deducted: x.deducted + e.deducted } : e); }
  const rows = [...one.values()].filter((e) => e.deducted < e.reported).map((e) => ({ ...e, done: countedAt(e.medId) > result.at })).sort((a, b) => Number(a.done) - Number(b.done) || (b.reported - b.deducted) / b.reported - (a.reported - a.deducted) / a.reported);
  const left = rows.filter((r) => !r.done), todo = left.map((r) => r.medId as string);
  return (
    <div className="sf" data-testid="shortfall-list">
      <div className="sf-h"><b>{left.length ? 'ยอดบนชั้นไม่พอ ' + nf(left.length) + ' ตัว — ควรนับ' : 'นับครบทุกตัวที่ยอดไม่พอแล้ว'}</b><small>ตัดได้เท่าที่แอปมี — นับชั้นก่อน แล้วแอปบอกว่าตัวไหนควรนับ substock ต่อ</small></div>
      {onWalk && todo.length > 1 && <button type="button" className="btn-primary cw-start" data-testid="short-walk" onClick={() => onWalk(todo)}><Glyph e="🔢" size={18} /> เดินนับทีละชั้น {todo.length > COUNT_GOAL ? COUNT_GOAL + ' ตัวแรก' : nf(todo.length) + ' ตัว'}</button>}
      {(all ? rows : rows.slice(0, 5)).map((r) => (
        <div key={r.medId} className="sf-row" data-done={r.done ? '1' : '0'}>
          <div>
            <b><MedText m={{ id: r.medId, name: r.name }} /></b>
            <span className="sf-bar" aria-hidden="true"><i style={{ width: Math.round((r.deducted / r.reported) * 100) + '%' }} /></span>
            <small>จ่าย {nf(r.reported)} · ตัดได้ {nf(r.deducted)} · ขาด <b>{nf(r.reported - r.deducted)}</b> {r.unit}</small>
          </div>
          {r.done && pairs?.has(r.medId) && onCountSub ? <button type="button" className="sf-sub" onClick={() => onCountSub(r.medId)} aria-label={'นับ substock ' + r.name}>นับ substock</button> : r.done ? <span className="sf-ok"><Glyph e="ok" size={18} /> นับแล้ว</span> : <button type="button" onClick={() => onCount(r.medId, todo)} aria-label={'นับ ' + r.name}>นับ</button>}
        </div>
      ))}
      <div className="sf-foot">
        {rows.length > 5 && <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'ย่อรายการ' : 'ดูทั้งหมด ' + nf(rows.length) + ' ตัว'}</button>}
        {left.length > 1 && <button type="button" onClick={() => onPrint(left.map((r) => r.medId))}><Glyph e="printer" size={17} /> พิมพ์ใบเดินนับ {nf(left.length)} ตัว</button>}
      </div>
    </div>
  );
}

export function ReconcileResultCard({ result, raced, onUndo, onDismiss, busy, progress, shortfall, next }: {
  /** another device's file of overlapping days is still deducted as well (result.raced) */
  raced?: boolean;
  result: ReconcileResult; onUndo: () => void; onDismiss: () => void; busy: boolean;
  /** undo in progress (one transaction per drug — 150 rows take about a minute) */
  progress?: { done: number; total: number } | null | undefined;
  /** <ShortfallList>, in place of the plain list of clamped drugs */
  shortfall?: ReactNode;
  /** where the day goes on from here */
  next?: ReactNode;
}) {
  const range = thRangeLabelIso(result.from, result.to);
  const stopped = !result.undone && result.todo && result.todo.rows > 0 ? result.todo : null;
  return (
    <div data-testid="reconcile-result" className="rc-result" data-undone={result.undone ? '1' : '0'} data-stopped={stopped ? '1' : undefined}>
      <div className="rc-result-head">
        <div className="rc-status-icon" aria-hidden="true">{result.undone ? '↶' : stopped ? '!' : '✓'}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800 }}>{result.undone ? 'ย้อนการตัดยอดแล้ว' : stopped ? 'ยังตัดไม่ครบ — เหลืออีก ' + nf(stopped.rows) + ' รายการ' : 'ตัดยอดเสร็จแล้ว'}</div>
          <div style={{ fontSize: 12, opacity: 0.92 }}>{range}{result.late && !result.undone ? ' · ลงเติมย้อนหลังให้ ' + nf(result.late) + ' ตัว' : ''}</div>
        </div>
        {!stopped && <button type="button" onClick={onDismiss} aria-label="ปิดสรุปผล" style={{ border: 0, background: 'rgba(255,255,255,.2)', color: '#fff', fontSize: 18, borderRadius: 999, minWidth: 38, minHeight: 38 }}>×</button>}
      </div>
      <div className="rc-result-body">
        {raced && result.raced && !result.undone && (
          <div className="rc-warn" data-tone="danger" role="alert" data-testid="raced" style={{ marginBottom: 10 }}>
            <b>หักซ้ำ {nf(result.raced.drugs)} ตัว — อีกเครื่องตัดไฟล์ของ {result.raced.files.map((f) => thRangeLabelIso(f.from, f.to)).join(' และ ')} พร้อมกัน</b>
            <div>กด “ย้อนการตัดยอดครั้งนี้” ด้านล่าง (ย้อนเครื่องเดียวพอ) แล้วแนบไฟล์นี้ใหม่ แอปจะบอกว่าเหลือส่วนไหนที่ยังไม่ได้ตัด</div>
          </div>
        )}
        {result.units && !result.undone ? (
          <FileSum rows={result.units.rows} units={result.units.file} lines={[
            { key: 'cut', label: '✓ ตัดยอดแล้ว', rows: result.applied, units: result.units.cut, tone: 'cut', items: result.entries.map((e) => ({ name: e.name, qty: e.reported, why: e.counted ? 'นับไว้แล้ว ไม่ตัดซ้ำ' : e.deducted < e.reported ? 'ชั้นมีแค่ ' + nf(e.deducted) + ' ' + e.unit : '' })) },
            ...(stopped ? [{ key: 'todo', label: 'ยังไม่ได้ตัด', rows: stopped.rows, units: stopped.units, tone: 'todo' as const }] : []),
            { key: 'done', label: 'เคยตัดไปแล้ว ไม่ตัดซ้ำ', rows: result.alreadyDone, units: result.units.already, tone: 'done' },
            { key: 'left', label: 'ไม่ได้ตัด', rows: result.leftOut?.length ?? 0, units: result.units.left, tone: 'left', items: (result.leftOut ?? []).map((x) => ({ name: x.name, qty: x.qty, why: LEFT_OUT_WHY[x.why] })) },
            { key: 'zero', label: 'จำนวน 0', rows: result.zeroQty, units: 0, tone: 'done' },
          ]} />
        ) : <span className="rc-pill">ตัดไว้ {nf(result.applied)} รายการ</span>}
        {stopped && <p className="rc-stop">ที่ตัดไปแล้วบันทึกครบ กด “ตัดยอดส่วนที่เหลือต่อ” ด้านล่างได้เลย แอปไม่ตัดซ้ำ</p>}
        {next && !result.undone && !stopped && next}
        {result.clamped.length > 0 && !result.undone && !stopped && shortfall}
        {result.clamped.length > 0 && !shortfall && !stopped && (
          <div style={{ marginTop: 10, background: 'var(--red-bg)', color: 'var(--red)', borderRadius: 11, padding: '9px 11px', fontSize: 12, lineHeight: 1.6 }}>
            <b>ยอดหน้างานไม่พอ — ตัดได้เท่าที่มี (ตรวจนับ/เติมยา):</b>
            {result.clamped.map((c) => <div key={c.name}>• {c.name}: ไฟล์จ่าย {nf(c.reported)} แต่ตัดได้ {nf(c.deducted)} {c.unit}</div>)}
          </div>
        )}
        {busy && progress && <div style={{ marginTop: 10 }}><ReconcileProgress done={progress.done} total={progress.total} undo /></div>}
        {!result.undone && result.entries.length > 0 && (
          <button type="button" disabled={busy} onClick={onUndo} style={{ marginTop: 10, width: '100%', border: '1.5px solid var(--red)', background: 'transparent', color: 'var(--red)', borderRadius: 12, fontWeight: 800, fontSize: 13, minHeight: 46, opacity: busy ? 0.5 : 1 }}>
            ↶ ย้อนการตัดยอดครั้งนี้ (ถ้าตัดผิดวัน/ผิดไฟล์)
          </button>
        )}
      </div>
    </div>
  );
}
