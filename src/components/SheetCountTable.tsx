// "นับชั้นวางยา" and "นับ substock" on "ลงตามใบ": one place at a time, in its own colour, along its own shelves (owner's request, Jan 2027: the two counts
// have to be told apart at a glance). A balance that agrees is one tap; one that does not opens the boxes, and the next drug follows by itself.
import { Fragment } from 'react';
import { hhmmBkk, nf, thDate } from '../utils/format';
import { entered } from '../utils/saveReview';
import { binDisplayAll } from '../store/selectors';
import { MedText } from './SameName';
import { SheetCount, type CountPlace } from './SheetCount';
import { countedOf } from '../utils/sheetCounts';
import type { Med, Tx } from '../types';

/** `n`: its number on the sheet; none for a drug the sheet only names at its foot. `picked`: written on the sheet, not saved yet. */
export interface CountLine { m: Med; /** where it is counted, when one page holds both */ place?: CountPlace; /** warehouse code, as on the paper check sheet */ code?: string; n?: number | undefined; foot?: boolean; picked: number; system: number; expired: number; busy: boolean; /** counted since the sheet was made */ at?: number | undefined; /** typed and not saved yet */ typed?: string | undefined; /** the history row of that count, when it is at hand */ tx?: Tx | undefined; /** cancels it; absent when it cannot be cancelled here */ undo?: (() => void) | undefined }
export const placeOf = (m: Med, place: CountPlace): string => (place === 'sub' ? m.binSub : binDisplayAll(m)) || '—';

export function SheetCountTable({ place, title, footTitle = 'ยาท้ายใบ', lines, openId, hotId, onOpen, onType, onSave }: {
  place: CountPlace; title?: string; footTitle?: string; lines: readonly CountLine[]; openId: string | null; /** the one the page has just led to */ hotId?: string | null; onOpen: (id: string | null) => void; onType: (m: Med, place: CountPlace, v: string) => void;
  onSave: (m: Med, counted: number, how: string | undefined, typed: boolean) => void;
}) {
  const firstFoot = lines.findIndex((x) => x.foot), codes = lines.some((x) => x.code !== undefined), cols = codes ? 7 : 6, today = thDate(Date.now());
  return (
    <table className="rs-t rs-ct" data-loc={place} data-testid="count-table">
      {title && <caption>{title}</caption>}
      <thead><tr><th className="rs-no rs-w">ที่</th><th className="rs-cp">ชั้น</th>{codes && <th className="rs-w">รหัสยา</th>}<th>รายการยา</th><th className="rs-q">ในแอป</th><th className="rs-r">นับได้<wbr />จริง</th><th className="rs-k">ตรง</th></tr></thead>
      {lines.map((x, i) => {
        const { m, system, picked, at } = x, id = m.id as string, open = openId === id, app = entered(system, m), toggle = () => onOpen(open ? null : id), found = at && x.tx ? countedOf(x.tx) : null, diff = at && x.tx ? x.tx.qty : 0, signed = (diff > 0 ? '+' : '−') + nf(Math.abs(diff));
        return (
          <Fragment key={id}>
            <tbody data-count={id} data-state={at ? 'done' : undefined} data-busy={x.busy ? '1' : undefined} data-diff={diff ? '1' : undefined} data-hot={hotId === id && !at ? '1' : undefined} data-open={open ? '1' : undefined}>
              {i === firstFoot && <tr className="rs-g"><td colSpan={cols}>{footTitle} ({nf(lines.length - i)} รายการ)</td></tr>}
              <tr>
                <td className="rs-no rs-w">{x.n ?? ''}</td>
                <td className="rs-cp"><b>{placeOf(m, place)}</b></td>
                {codes && <td className="rs-w rs-c"><small>{x.code || '—'}</small></td>}
                <td className="rs-nm"><MedText m={m} />
                  {picked > 0 && <small className="rs-new">{place === 'sub' ? 'หยิบ ' : 'เติม '}{entered(picked, m).amount} ในใบ ยังไม่บันทึก</small>}
                  {place === 'sub' && x.expired > 0 && <small>รวม lot หมดอายุ {nf(x.expired)}</small>}</td>
                <td className="rs-q"><b>{app.amount}</b>{app.eq && <small>({nf(system)} {m.unit})</small>}</td>
                <td className="rs-r"><button type="button" className="rs-ink" aria-expanded={open} aria-label={'นับได้จริง ' + m.name} onClick={toggle}>{x.typed && !open && !x.busy ? <><b>{nf(+x.typed)}</b><small>{m.unit}</small><small className="rs-red">ยังไม่บันทึก</small></> : diff && found !== null ? <><b>{nf(found)}</b><small>{m.unit}</small><small className="rs-df" aria-label={'ต่างจากในแอป ' + signed}>{signed}</small></> : at ? <small>นับแล้ว<br />{thDate(at) === today ? hhmmBkk(at) : thDate(at)}</small> : <i>แตะ</i>}</button></td>
                <td className="rs-k"><button type="button" className="rs-tick" data-on={at ? '1' : undefined} role="checkbox" aria-checked={!!at && !diff} disabled={x.busy} aria-label={'ตรงกับในแอป ' + m.name + ' ' + app.amount}
                  onClick={() => { if (at || picked > 0 || x.typed) toggle(); else onSave(m, system, undefined, false); }}>{x.busy ? <i className="rs-spin" role="img" aria-label="กำลังบันทึก" /> : diff ? <small>แก้แล้ว</small> : at ? <b>✓</b> : null}</button></td>
              </tr>
              {open && <tr className="rs-ed"><td colSpan={cols}>{at && x.tx && <div className="rs-was" data-testid="count-was"><p>นับโดย {x.tx.by} {thDate(at) === today ? '' : thDate(at) + ' '}{hhmmBkk(at)} น.{found !== null && <><br />นับได้ {nf(found)} {m.unit} · {diff ? 'ต่างจากในแอปตอนนั้น ' + signed : 'ตรงกับในแอป'}</>}</p>{x.undo && <button type="button" className="rs-fix rs-undo" disabled={x.busy} onClick={x.undo}>ยกเลิกการนับนี้</button>}</div>}<SheetCount med={m} place={place} picked={picked} system={system} busy={x.busy} draft={picked > 0 ? '' : x.typed ?? ''} {...(picked > 0 ? {} : { onType: (v: string) => onType(m, place, v) })} onSave={(n, how) => onSave(m, n, how, true)} onClose={() => onOpen(null)} /></td></tr>}
            </tbody>
          </Fragment>
        );
      })}
    </table>
  );
}
