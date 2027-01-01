// "นับชั้นวางยา" and "นับ substock" on "ลงตามใบ": one place at a time, in its own colour, along its own shelves (owner's request, Jan 2027: the two counts
// have to be told apart at a glance). A balance that agrees is one tap; one that does not opens the boxes, and the next drug follows by itself.
import { Fragment } from 'react';
import { hhmmBkk, nf, thDate } from '../utils/format';
import { entered } from '../utils/saveReview';
import { binDisplayAll } from '../store/selectors';
import { MedText } from './SameName';
import { SheetCount, type CountPlace } from './SheetCount';
import type { Med } from '../types';

/** `n`: its number on the sheet; none for a drug the sheet only names at its foot. `picked`: written on the sheet, not saved yet. */
export interface CountLine { m: Med; /** where it is counted, when one page holds both */ place?: CountPlace; /** warehouse code, as on the paper check sheet */ code?: string; n?: number | undefined; foot?: boolean; picked: number; system: number; expired: number; busy: boolean; /** counted since the sheet was made */ at?: number | undefined }
export const placeOf = (m: Med, place: CountPlace): string => (place === 'sub' ? m.binSub : binDisplayAll(m)) || '—';

export function SheetCountTable({ place, title, footTitle = 'ยาท้ายใบ', lines, openId, onOpen, onSave }: {
  place: CountPlace; title?: string; footTitle?: string; lines: readonly CountLine[]; openId: string | null; onOpen: (id: string | null) => void;
  onSave: (m: Med, counted: number, how: string | undefined, typed: boolean) => void;
}) {
  const firstFoot = lines.findIndex((x) => x.foot), codes = lines.some((x) => x.code !== undefined), cols = codes ? 7 : 6, today = thDate(Date.now());
  return (
    <table className="rs-t rs-ct" data-loc={place} data-testid="count-table">
      {title && <caption>{title}</caption>}
      <thead><tr><th className="rs-no rs-w">ที่</th><th className="rs-cp">ชั้น</th>{codes && <th className="rs-w">รหัสยา</th>}<th>รายการยา</th><th className="rs-q">ในแอป</th><th className="rs-r">นับได้<wbr />จริง</th><th className="rs-k">ตรง</th></tr></thead>
      {lines.map((x, i) => {
        const { m, system, picked, at } = x, id = m.id as string, open = openId === id, app = entered(system, m), toggle = () => onOpen(open ? null : id);
        return (
          <Fragment key={id}>
            <tbody data-count={id} data-state={at ? 'done' : undefined} data-open={open ? '1' : undefined}>
              {i === firstFoot && <tr className="rs-g"><td colSpan={cols}>{footTitle} ({nf(lines.length - i)} รายการ)</td></tr>}
              <tr>
                <td className="rs-no rs-w">{x.n ?? ''}</td>
                <td className="rs-cp"><b>{placeOf(m, place)}</b></td>
                {codes && <td className="rs-w rs-c"><small>{x.code || '—'}</small></td>}
                <td className="rs-nm"><MedText m={m} />
                  {picked > 0 && <small className="rs-new">{place === 'sub' ? 'หยิบ ' : 'เติม '}{entered(picked, m).amount} ในใบ ยังไม่บันทึก</small>}
                  {place === 'sub' && x.expired > 0 && <small>รวม lot หมดอายุ {nf(x.expired)}</small>}</td>
                <td className="rs-q"><b>{app.amount}</b>{app.eq && <small>({nf(system)} {m.unit})</small>}</td>
                <td className="rs-r"><button type="button" className="rs-ink" aria-expanded={open} aria-label={'นับได้จริง ' + m.name} onClick={toggle}>{at ? <small>นับแล้ว<br />{thDate(at) === today ? hhmmBkk(at) : thDate(at)}</small> : <i>แตะ</i>}</button></td>
                <td className="rs-k"><button type="button" className="rs-tick" data-on={at ? '1' : undefined} role="checkbox" aria-checked={!!at} disabled={x.busy} aria-label={'ตรงกับในแอป ' + m.name + ' ' + app.amount}
                  onClick={() => { if (at || picked > 0) toggle(); else onSave(m, system, undefined, false); }}>{x.busy ? <small>…</small> : at ? <b>✓</b> : null}</button></td>
              </tr>
              {open && <tr className="rs-ed"><td colSpan={cols}><SheetCount med={m} place={place} picked={picked} system={system} busy={x.busy} onSave={(n, how) => onSave(m, n, how, true)} onClose={() => onOpen(null)} /></td></tr>}
            </tbody>
          </Fragment>
        );
      })}
    </table>
  );
}
