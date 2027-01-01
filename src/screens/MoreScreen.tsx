import { Glyph } from '../components/Glyph';
import { useApp } from '../store/AppContext';
import { useState } from 'react';
import { MENU } from '../navLabels';
import { moreMenuGroups } from '../moreMenu';
import { PRACTICE, inPractice } from '../practice';
import ManualDialog from './ManualDialog';
import versionRaw from '../../VERSION?raw';

const APP_VERSION = versionRaw.trim();

/**
 * Every new feature this session landed as one more row in a flat list — reasonable one at a
 * time, but the list itself never got redesigned as it grew, so it turned into 8 undifferentiated
 * rows mixing daily-use screens with once-a-fortnight admin tools (reported: "ฟังก์ชั่นเยอะแต่หายาก").
 * Grouped by how often/who actually opens each one, with an icon per row so scanning the list
 * doesn't require reading every line of text — the fix for "too many flat options" is chunking
 * them, not cutting features nobody asked to remove.
 */
export default function MoreScreen() {
  const { state, go, userName, roleLabel, logout, checkForUpdateNow } = useApp();
  const [manualOpen, setManualOpen] = useState(false);
  // Same count the bottom nav's "เพิ่มเติม" tab badges now (see App.tsx) — repeated right on
  // the row itself so it still reads clearly once someone's actually inside this screen and
  // the nav's own badge is out of view.
  const pendingUsers = state.users.filter((u) => !u.active).length;

  const groups = moreMenuGroups(state.role, pendingUsers);

  return (
    <div className="more-screen" style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      {/* คืนยา is daily work at the dispensing counter — its own screen and the first, biggest thing here (real request: "ต้องแยกออกจากยาเสีย/ยาหมดอายุ
          ... ต้องมีความเด่น") */}
      <button type="button" data-testid="more-returns" onClick={() => go('returns')} className="more-hero press-spring">
        <span className="more-hero-ico" aria-hidden="true"><Glyph e="↩️" size={26} /></span>
        <span className="more-hero-txt"><b>{MENU.returns}</b><small>ผู้ป่วยคืน / เหลือจากหน่วยงาน — กรอก HN แล้วเลือกยาที่คืน</small></span>
        <span className="more-hero-go" aria-hidden="true">→</span>
      </button>
      {groups.map((g) => (
        <div key={g.title} className="more-group" style={{ marginBottom: 16 }}>
          <div className="section-eyebrow" style={{ fontSize: 11.5, margin: '0 3px 7px' }}>{g.title.toUpperCase()}</div>
          <div className="card stagger" style={{ overflow: 'hidden' }}>
            {g.items.map((m) => (
              <button key={m.label} onClick={() => go(m.screen)} className="row-interactive" style={{ width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid var(--border-soft)', background: 'var(--bg-card)', padding: '13px 13px', minHeight: 58, display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="ico-tile" data-tone={m.tone ?? 'brand'} aria-hidden="true"><Glyph e={m.icon} size={21} /></span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{m.label}</span>
                    {!!m.badge && (
                      <span style={{ flex: 'none', minWidth: 17, height: 17, padding: '0 4px', borderRadius: 9, background: 'var(--amber)', color: 'var(--bg-card)', fontSize: 11, fontWeight: 800, lineHeight: '17px', textAlign: 'center' }}>{m.badge}</span>
                    )}
                  </span>
                  <span className="muted" style={{ display: 'block', fontSize: 11, marginTop: 1, lineHeight: 1.35 }}>{m.sub}</span>
                </span>
                <span className="row-arrow" style={{ color: 'var(--green)', fontSize: 16, flex: 'none' }}>→</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="card" style={{ padding: 13, marginBottom: 14 }}>
        <div className="muted" style={{ fontSize: 12 }}>เข้าใช้งานเป็น</div>
        <div style={{ fontSize: 15.5, fontWeight: 600, marginTop: 2 }}>{userName()}</div>
        <div className="muted" style={{ fontSize: 12.5 }}>{roleLabel()} · รพ.กรงปินัง</div>
      </div>

      <button onClick={() => setManualOpen(true)} data-testid="more-open-manual" style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: 12, borderRadius: 11, fontSize: 14, fontWeight: 700, minHeight: 48, marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Glyph e="📖" size={20} /> คู่มือการใช้งาน</button>
      {manualOpen && <ManualDialog onClose={() => setManualOpen(false)} />}
      {!inPractice() && <a className="more-practice" data-testid="more-open-practice" href={PRACTICE.url} target="_blank" rel="noopener noreferrer"><b>{PRACTICE.label}</b><small>{PRACTICE.sub} · เปิดเป็นอีกหน้าหนึ่ง</small></a>}
      <button onClick={logout} style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--red)', padding: 14, borderRadius: 11, fontSize: 14.5, fontWeight: 600, minHeight: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Glyph e="exit" size={20} /> ออกจากระบบ</button>

      {/* Real-world request: "อยากให้มีปุ่มที่ใช้สำหรับการตรวจหาว่ามีเวอร์ชั่นล่าสุดหรือยัง ดีกว่า
          มานั่งรอ" — checkForUpdateNow() (AppContext.tsx) re-checks right now instead of waiting
          for the hourly/visibility-change timer or the real-time meta/settings push to notice a
          deploy that just landed. */}
      <button
        onClick={checkForUpdateNow}
        disabled={state.checkingUpdate}
        style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: 12, borderRadius: 11, fontSize: 13, fontWeight: 600, minHeight: 46, marginTop: 10, opacity: state.checkingUpdate ? 0.6 : 1 }}
      >
        {state.checkingUpdate ? 'กำลังตรวจสอบ...' : 'ตรวจสอบเวอร์ชันล่าสุด'}
      </button>
      <div className="muted" style={{ textAlign: 'center', fontSize: 11, marginTop: 10 }}>เวอร์ชัน {APP_VERSION}</div>
    </div>
  );
}
