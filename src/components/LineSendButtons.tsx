import { iconText } from './Glyph';
// Home-screen card: "send a LINE alert about drugs whose substock is 0" — two wordings the person picks from (see scripts/notify-substock-zero.mjs).
// Needs the person's own GitHub token once per device (src/utils/githubDispatch.ts); one press + one confirm sends via GitHub → MOPH Notify.
import { useState } from 'react';
import { clearToken, dispatchErrorText, dispatchWorkflow, readToken, saveToken, workflowPageUrl } from '../utils/githubDispatch';

const WORKFLOW = 'substock-zero-notify.yml';
type Mode = 'emergency' | 'cycle';
const OPTIONS: { mode: Mode; label: string; confirm: string }[] = [
  { mode: 'emergency', label: '🚨 ยาหมดแล้ว — แจ้งเบิกฉุกเฉิน', confirm: 'ส่งข้อความ “ยา substock หมดแล้ว — ต้องเบิกฉุกเฉิน”' },
  { mode: 'cycle', label: '📦 ถึงรอบเบิก — รีบนำยาเข้า substock', confirm: 'ส่งข้อความ “ถึงรอบเบิกแล้ว — รีบนำยาเข้า substock”' },
];

export function LineSendButtons({ count, toast }: { count: number; toast: (t: string) => void }) {
  const [token, setToken] = useState(readToken);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const btn = { minHeight: 44, padding: '8px 14px', borderRadius: 10, fontSize: 12.5, fontWeight: 700 } as const;

  const save = () => {
    const r = saveToken(draft);
    if (r === 'invalid') { toast('token ไม่ถูกต้อง — ต้องขึ้นต้นด้วย github_pat_ (ดูวิธีสร้างในคู่มือ)'); return; }
    if (r === 'blocked') { toast('เบราว์เซอร์นี้ไม่ยอมให้เก็บ token ไว้ในเครื่อง'); return; }
    setToken(readToken()); setDraft(''); toast('บันทึก token ไว้ในเครื่องนี้แล้ว');
  };
  const send = async (mode: Mode) => {
    setBusy(true);
    try {
      const status = await dispatchWorkflow(WORKFLOW, { mode }, token);
      if (status === 204) { toast('สั่งส่งแจ้งเตือนแล้ว — ข้อความเข้ากลุ่ม LINE ภายใน ~1 นาที'); setPending(null); }
      else toast(dispatchErrorText(status));
    } catch { toast('ติดต่อ GitHub ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่'); }
    finally { setBusy(false); }
  };

  return (
    <div className="card" style={{ padding: 13, marginBottom: 16 }} data-testid="line-send-card">
      <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 3 }}>{iconText('📨 ส่งแจ้งเตือนทาง LINE — ยา substock เป็น 0 (')}{count} รายการ)</div>
      <div className="muted" style={{ fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>เลือกข้อความที่ต้องการส่งเข้ากลุ่ม LINE (ส่งรายการยาที่ substock เป็น 0 ทั้งหมด)</div>
      {token ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {OPTIONS.map((o) => (pending === o.mode ? (
              <div key={o.mode} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: 10, borderRadius: 10, border: '1px solid var(--amber)' }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, flex: '1 1 200px' }}>{o.confirm} ({count} รายการ)?</span>
                <button type="button" className="btn-primary" data-testid={'line-confirm-' + o.mode} disabled={busy} onClick={() => void send(o.mode)} style={{ ...btn, opacity: busy ? 0.6 : 1 }}>{busy ? 'กำลังส่ง…' : 'ยืนยันส่ง'}</button>
                <button type="button" className="btn-outline" disabled={busy} onClick={() => setPending(null)} style={btn}>ยกเลิก</button>
              </div>
            ) : (
              <button key={o.mode} type="button" className="btn-outline press-spring" data-testid={'line-send-' + o.mode} disabled={busy || count === 0} onClick={() => setPending(o.mode)} style={{ ...btn, textAlign: 'left' }}>{o.label}</button>
            )))}
          </div>
          <button type="button" onClick={() => { clearToken(); setToken(''); setPending(null); }} style={{ marginTop: 10, background: 'none', border: 'none', color: 'var(--muted)', fontSize: 11.5, textDecoration: 'underline', padding: 4 }}>ลบ token ในเครื่องนี้</button>
        </>
      ) : (
        <div>
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.7, marginBottom: 8 }}>
            ครั้งแรก: วาง <b>GitHub token</b> ของคุณ (GitHub → Settings → Developer settings → Fine-grained tokens, เลือกเฉพาะ repo OPD-DRUG-STOCK-MANAGER, สิทธิ์ <b>Actions: Read and write</b>) เก็บไว้ในเครื่องนี้เท่านั้น
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input type="password" autoComplete="off" spellCheck={false} placeholder="github_pat_…" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="GitHub token" data-testid="line-token" style={{ flex: '1 1 220px', minHeight: 44, border: '1px solid var(--border)', borderRadius: 9, padding: '8px 10px', fontSize: 14 }} />
            <button type="button" className="btn-primary" data-testid="line-token-save" disabled={!draft.trim()} onClick={save} style={{ ...btn, opacity: draft.trim() ? 1 : 0.6 }}>บันทึก token</button>
          </div>
        </div>
      )}
      <a href={workflowPageUrl(WORKFLOW)} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 2, padding: '9px 0', minHeight: 32, fontSize: 11.5, color: 'var(--muted)' }}>หรือเปิดหน้า GitHub เอง ↗</a>
    </div>
  );
}
