import { useApp } from '../store/AppContext';
import { nf } from '../utils/format';
import { readDraft } from '../utils/draft';
import { unsavedOnSheets, type Written } from '../utils/refillSheet';
import { Glyph } from './Glyph';

/** What was put in and never saved, on the first page. A basket survives closing the app and the automatic sign-out, but nothing outside its own page said it
 * was there: the drugs were on the shelf and the app never heard of them. Nothing unsaved, nothing shown. */
export function UnsavedWork() {
  const { state, go, setRecvTab } = useApp();
  const typed = (x: Record<string, string>) => Object.values(x).filter((v) => v !== '').length;
  const sheet = unsavedOnSheets(readDraft<Record<string, Written>>('refill-written', state.myUid), state.txs);
  const left = [
    { id: 'sheet', n: sheet, what: 'ลงตามใบ', unit: 'ตัว', run: () => go('refillsheet') },
    { id: 'refill', n: Object.keys(state.cart).length, what: 'เติมหน้างาน', unit: 'ตัว', run: () => go('tconfirm') },
    { id: 'receive', n: state.recvItems.length, what: 'ใบรับเข้า', unit: 'รายการ', run: () => { setRecvTab('in'); go('receive'); } },
    { id: 'returns', n: state.returnCart.length, what: 'คืนยา', unit: 'รายการ', run: () => go('returns') },
    { id: 'count', n: typed(state.countInputs) + typed(state.subCountInputs), what: 'นับสต็อก', unit: 'ตัว', run: () => go('count') },
  ].filter((x) => x.n > 0);
  if (!left.length) return null;
  return (
    <section className="unsaved" data-testid="unsaved-work" role="status">
      <span className="unsaved-h"><Glyph e="⏳" size={20} /><span><b>ยังไม่ได้บันทึก</b><small>ยอดในแอปยังไม่เปลี่ยน</small></span></span>
      <span className="unsaved-b">{left.map((x) => <button key={x.id} type="button" onClick={x.run}>{x.what} <b>{nf(x.n)}</b> {x.unit} ›</button>)}</span>
    </section>
  );
}
