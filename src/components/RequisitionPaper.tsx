// The requisition on the screen, line for line what is printed: looked at before it is issued, and afterwards with what has come so far.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../store/AppContext';
import { reqCountFresh } from '../store/selectors';
import { binCompare } from '../utils/binRange';
import { fetchWhRequestSheet, periodOf, type WhRequestSheet, type WhSheetBody } from '../store/repositories/whRequestRoundsRepo';
import type { ReqCategory } from '../data/reqCategories';
import { HOSPITAL_CREST_DATA_URI } from '../utils/crestImage';
import { roundLong, type RoundKey } from '../utils/requisitionRounds';
import { printFontCss } from '../utils/printFont';
import { nf, thDate, thTime } from '../utils/format';
import { withTimeout } from '../utils/timeout';
import { BottomSheet } from './BottomSheet';

type Row = WhSheetBody['rows'][number];
type View = 'ask' | 'all' | 'mark';
/** The order of the printed sheet: the old sheet's own numbers first, the rest along the shelves. */
const inOrder = (rows: readonly Row[]): Row[] => rows.slice().sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || binCompare(a.bin, b.bin));

function Paper({ body, period, facts, got, uncounted, onCount }: { body: WhSheetBody; period: RoundKey; facts: ReactNode; /** what has come of each drug, and what the sheet waits for: with the goods of the sheet before that were said to be on their way. Absent when that cannot be told */ got?: ((id: string) => { have: number; of: number } | null) | undefined; uncounted?: ((id: string) => boolean) | undefined; /** a balance that looks wrong is counted from here */ onCount?: ((id: string) => void) | undefined }) {
  const rows = useMemo(() => inOrder(body.rows).map((r, i) => ({ r, n: i + 1 })), [body]);
  const [view, setView] = useState<View>('ask'), [find, setFind] = useState('');
  const asks = (r: Row) => r.qty > 0 || !!r.hand;
  const marked = (r: Row) => { if (!r.id) return false; if (!got) return !!uncounted?.(r.id); const g = got(r.id); return !!g && g.have < g.of; };
  const count = { ask: rows.filter((x) => asks(x.r)).length, all: rows.length, mark: rows.filter((x) => marked(x.r)).length };
  const q = find.trim().toLowerCase();
  // A name being looked for is found wherever it stands, also among the lines the view leaves out.
  const shown = rows.filter(({ r }) => (q ? [r.name, r.strength, r.whCode].join(' ').toLowerCase().includes(q) : view === 'all' || (view === 'ask' ? asks(r) : marked(r))));
  const owes = rows.some((x) => x.r.carryOver), cols = 7 + (owes ? 1 : 0) + (got ? 1 : 0);
  const chip = (v: View, text: string) => <button type="button" data-v={v === 'mark' ? 'diff' : v} data-testid={'req-view-' + v} aria-pressed={view === v && !q} disabled={!count[v]} onClick={() => { setView(v); setFind(''); }}>{text} <b>{nf(count[v])}</b></button>;
  return (
    <div className="rs rqp" data-testid="req-paper">
      <style>{printFontCss()}</style>
      <div className="rs-find"><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="หายาในใบขอเบิก" aria-label="หายาในใบขอเบิก" /></div>
      <div className="rs-paper">
        <header className="rs-lh">
          <div className="rs-org"><img src={HOSPITAL_CREST_DATA_URI} alt="" /><div><b>โรงพยาบาลกรงปินัง</b><span>ห้องยา ฝ่ายเภสัชกรรม</span></div></div>
          <h2>{body.heading}<small>{roundLong(period)}</small></h2>
          <div className="rs-facts">{facts}</div>
        </header>
        {body.banner && <p className="rqp-banner">{body.banner}</p>}
        <div className="rs-tally" role="group" aria-label="ดูเฉพาะ">{chip('ask', 'ที่ขอ')}{chip('all', 'ทั้งใบ')}{(got || uncounted) && chip('mark', got ? 'ยังไม่ครบ' : 'ยังไม่นับ')}</div>
        <p className="rs-sub">{body.sub}{onCount && <><br /><b>ยอดไหนน่าสงสัย แตะที่ช่องคงเหลือเพื่อนับตัวนั้น</b></>}</p>
        <table className="rs-t rqp-t" data-got={got ? '1' : undefined}>
          <thead><tr><th className="rs-no">ที่</th><th className="rs-w">รหัสยา</th><th>รายการยา</th><th className="rs-w">หน่วย</th><th className="rqp-n rqp-max">Max</th><th className="rqp-n">คงเหลือ</th>{owes && <th className="rqp-n rs-w">ยาที่ค้าง</th>}<th className="rs-q">ขอเบิก</th>{got && <th className="rqp-n">ได้รับ</th>}</tr></thead>
          <tbody>
            {shown.map(({ r, n }) => {
              const have = got && r.id ? got(r.id) : null, late = marked(r);
              return (
                <tr key={n} data-req={r.id ?? n} data-zero={asks(r) ? undefined : '1'}>
                  <td className="rs-no">{n}</td>
                  <td className="rs-w rs-c"><small>{r.whCode || '—'}</small></td>
                  <td className="rs-nm"><b>{r.name} {r.strength}</b><small className="rqp-more">{[r.whCode, r.unit].filter(Boolean).join(' · ')}{r.carryOver ? ' · ค้างใบก่อน ' + nf(r.carryOver) : ''}</small>{r.note && <small>{r.note}</small>}{late && !got && <small className="rs-df">ยังไม่ได้นับยืนยัน</small>}</td>
                  <td className="rs-w rs-c"><small>{r.unit}</small></td>
                  <td className="rqp-n rqp-max">{r.par === undefined ? '—' : typeof r.par === 'number' ? nf(r.par) : r.par}</td>
                  <td className="rqp-n">{r.hand ? '' : onCount && r.id ? <button type="button" className="rqp-c" aria-label={'นับ ' + r.name + ' ' + (r.strength ?? '') + ' คงเหลือในแอป ' + nf(r.curBalance ?? 0)} onClick={() => onCount(r.id!)}>{nf(r.curBalance ?? 0)}</button> : nf(r.curBalance ?? 0)}</td>
                  {owes && <td className="rqp-n rs-w">{r.carryOver ? nf(r.carryOver) : '—'}</td>}
                  <td className="rs-q">{r.hand ? <small>เขียนเอง</small> : r.qty === 0 ? '0' : r.boxes ? <><b>{nf(r.boxes)} กล่อง</b><small>({nf(r.qty)})</small></> : <b>{nf(r.qty)}</b>}</td>
                  {got && <td className="rqp-n" data-late={late && have?.have ? '1' : undefined}>{have ? (late ? nf(have.have) : <b role="img" aria-label="ได้ครบ">✓</b>) : ''}</td>}
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={cols} className="rs-c">{q ? 'ไม่พบยานี้ในใบ' : 'ไม่มีรายการ'}</td></tr>}
          </tbody>
        </table>
        {body.held.length > 0 && <section className="rs-nil"><h3>ยาขาดชั่วคราว {nf(body.held.length)} รายการ <span>(ไม่รวมในใบนี้)</span></h3><div>{body.held.map((h) => <p key={h.name}><span>{h.name}</span><i>{h.reason}</i></p>)}</div></section>}
        {body.signers && <div className="rqp-sign">{body.signers.map((s) => <p key={s.role}><i />{s.name ? '(' + s.name + ')' : ''}<span>{s.role}</span></p>)}</div>}
      </div>
    </div>
  );
}

/** The sheet as it would go out now. Nothing is recorded by looking. */
export function RequisitionPreview({ cat, coming, period, warn, onBack, onCount, children }: { cat: ReqCategory; /** what the reader must know before issuing */ warn: ReactNode; coming: readonly string[]; period: RoundKey; onBack: () => void; onCount: (id: string) => void; children: ReactNode }) {
  const { state, previewRequisition } = useApp();
  const body = useMemo(() => previewRequisition(cat, coming), [cat, coming, state]); // eslint-disable-line react-hooks/exhaustive-deps -- worked out from the whole state
  const open = useMemo(() => { const now = Date.now(); return new Set(state.meds.filter((m) => !reqCountFresh(m, now)).map((m) => m.id as string)); }, [state.meds]);
  return (
    <BottomSheet open onClose={onBack} title="ตัวอย่างใบ — ยังไม่ได้ออก">
      {warn}
      <Paper body={body} period={period} facts={<>ยังไม่ได้ออก<br />ยอด ณ {thDate(Date.now())} {thTime(Date.now())}</>} uncounted={(id) => open.has(id)} onCount={onCount} />
      <div className="rqp-foot">{children}</div>
    </BottomSheet>
  );
}

/** A sheet that was issued, as it was printed. */
export function IssuedRequisition({ sheetId, onClose }: { sheetId: string; onClose: () => void }) {
  const { state, reprintRequisition } = useApp();
  const [s, setS] = useState<{ raw: WhRequestSheet; body: WhSheetBody; period: RoundKey; cat: ReqCategory; at: number; by: string } | 'wait' | 'none' | 'err'>('wait');
  useEffect(() => {
    let on = true;
    withTimeout(fetchWhRequestSheet(sheetId)).then((r) => { if (on) setS(r?.sheet ? { raw: r, body: JSON.parse(r.sheet) as WhSheetBody, period: periodOf(r), cat: r.category, at: r.printedAt, by: r.printedBy } : 'none'); }).catch(() => { if (on) setS('err'); });
    return () => { on = false; };
  }, [sheetId]);
  const ready = typeof s === 'object' ? s : null;
  // What came is known line by line only for the sheet that still stands.
  const stands = !!ready && state.whRounds[ready.cat]?.sheetId === sheetId && ready.body.rows.some((r) => r.id);
  const got = (id: string) => { const l = state.whRequested[id]; return l && l.printedAt === ready!.at ? { have: l.received, of: l.qty } : null; };
  return (
    <BottomSheet open onClose={onClose} title="ใบขอเบิก">
      {ready ? <>
        <Paper body={ready.body} period={ready.period} facts={<>พิมพ์ {thDate(ready.at)} {thTime(ready.at)}<br />{ready.by}</>} got={stands ? got : undefined} />
        <div className="rqp-foot"><button type="button" className="btn-primary" onClick={() => reprintRequisition(ready.raw)}>พิมพ์ซ้ำใบเดิม</button></div>
      </> : <p className="ws-sub" role="status">{s === 'wait' ? 'กำลังเปิดใบ…' : s === 'none' ? 'ใบนี้ออกก่อนแอปเริ่มเก็บสำเนา จึงเปิดดูไม่ได้' : 'เปิดใบไม่สำเร็จ — ปิดแล้วลองใหม่อีกครั้ง'}</p>}
    </BottomSheet>
  );
}
