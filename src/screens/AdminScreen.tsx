import { Glyph, iconText } from '../components/Glyph';
import { useState } from 'react';
import { useApp } from '../store/AppContext';
import { thDate, thTime } from '../utils/format';
import { userStatusOf, userActivityByName, activityForUser, displayNameKey, normalizeDisplayName } from '../store/selectors';
import type { AdminTab, AuditFilter, MedCountTsIssue, Role, User } from '../types';
import { EmptyState } from '../components/EmptyState';
import { SearchInput } from '../components/SearchInput';
import { QrCode } from '../components/QrCode';
import { Badge } from '../components/Badge';
import { BottomSheet } from '../components/BottomSheet';

const ADMIN_TABS: [AdminTab, string][] = [['users', 'ผู้ใช้งาน'], ['audit', 'Audit log']];
const ROLES: Role[] = ['pharm', 'tech', 'admin'];
const ROLE_COLOR: Record<Role, string> = { admin: 'var(--red)', pharm: 'var(--green)', tech: 'var(--amber-ink)' };
const ROLE_BG: Record<Role, string> = { admin: 'var(--red-bg)', pharm: 'var(--green-tint)', tech: 'var(--amber-bg)' };
// Same role→color meaning as ROLE_COLOR above, just mapped onto the app's gradient tiles
// (see HomeScreen's toneGradient / report/shared.tsx's toneGradient) for the role-count stat
// tiles below — these colors were never a severity scale here, just each role's own identity
// color, so brightening them into a gradient doesn't change what they mean.
const ROLE_GRADIENT: Record<Role, string> = { admin: 'linear-gradient(135deg, #3b6ea8, #234a78)', pharm: 'var(--grad-brand)', tech: 'var(--grad-amber)' };
function initialsOf(name: string): string {
  const cleaned = name.replace(/^(ภญ\.|ภก\.|จพ\.|กภ\.|นาง|นางสาว|นาย)\s*/, '').trim();
  return (cleaned[0] || name[0] || '?').toUpperCase();
}
const AUDIT_FILTERS: [AuditFilter, string][] = [['all', 'ทั้งหมด'], ['users', 'บัญชีผู้ใช้'], ['stock', 'สต็อก/ธุรกรรม']];
const USER_TYPES = ['login', 'idle_logout', 'user_registered', 'user_approved', 'user_rejected', 'user_password_reset', 'user_role_changed', 'user_status_changed', 'user_edited'];
const TYPE_LABEL: Record<string, string> = {
  login: 'เข้าสู่ระบบ', idle_logout: 'ออกจากระบบอัตโนมัติ (ไม่มีการใช้งานนาน)', user_registered: 'สมัครสมาชิก', user_approved: 'อนุมัติบัญชี', user_rejected: 'ปฏิเสธคำขอสมัคร', user_password_reset: 'รีเซ็ตรหัสผ่านผู้ใช้', user_role_changed: 'เปลี่ยนบทบาท', user_status_changed: 'เปิด/ปิดบัญชี', par_updated: 'ปรับ par level', qr_manual: 'กรอกรหัส QR ด้วยมือ',
  med_added: 'เพิ่มยาใหม่', med_edited: 'แก้ไขข้อมูลยา', med_status_changed: 'เปิด/ปิดใช้งานยา', med_deleted: 'ลบยาถาวร',
  receive_from_central: 'รับเข้า substock', receive_pending: 'รับเข้า (รออนุมัติ)', receive_rejected: 'ปฏิเสธคำขอรับเข้า', transfer_to_floor: 'เติมหน้างาน',
  adjust: 'ปรับยอด', return: 'คืนยา', damaged: 'ยาเสีย/ชำรุด', expired: 'ยาหมดอายุ', count: 'นับสต็อกหน้างาน', reconcile_hosxp: 'นำเข้า HOSxP',
  ward_move_out: 'ย้ายชั้นวาง (ต้นทาง)', ward_move_in: 'ย้ายชั้นวาง (ปลายทาง)',
  stock_ledger_reset: 'รีเซ็ตบัตรสต็อกยาทุกตัว',
  quantity_reset: 'รีเซ็ตจำนวนยาทุกตัวเป็น 0',
  user_edited: 'แก้ไขข้อมูลบัญชี',
  stock_hold_started: 'ทำเครื่องหมายยาขาดชั่วคราว', stock_hold_ended: 'ยกเลิกยาขาดชั่วคราว',
  stock_drift_detected: 'ตรวจพบความเพี้ยนของยอดคงคลัง (ตรวจสอบอัตโนมัติ)',
  med_data_repair: 'ซ่อมแซมข้อมูลวันที่นับสต็อกที่เสีย',
  reconcile_range_fixed: 'แก้ช่วงวันที่ของรอบตัดยอด HOSxP (สคริปต์ดูแลระบบ)',
};
// commitCount (floor) and commitSubCount (substock) both log type:'count' — TYPE_LABEL alone
// can't tell them apart (one key, one label), so this reads the row's loc too, the same
// disambiguator fetchSubstockLedger's SUBSTOCK_LEDGER_TYPES filter uses for the same reason.
function typeLabelOf(e: { type: string; loc?: string | undefined }): string {
  if (e.type === 'count' && e.loc === 'substock') return 'นับสต็อก substock';
  return TYPE_LABEL[e.type] || e.type;
}

// The app has no URL-based routing (see App.tsx — `screen`/`authMode` are plain in-memory
// state, not route params), so this can only ever land someone on the login screen, not
// directly on its "สมัครสมาชิก" tab. Still saves a new hire from having to be told/type the
// URL by hand, which — going by real deployments starting with exactly one lone admin account
// (see this screen's own empty เภสัชกร/จพ.เภสัชกรรม counts) — is the actual first hurdle to
// the rest of the team ever showing up here at all. Derived at runtime (origin + Vite's own
// BASE_URL, the same base vite.config.ts computes for GitHub Pages) rather than hardcoded, so
// it stays correct if this is ever hosted somewhere else.
// Manually-run workflow that resets a user's password — see docs/ADMIN_PASSWORD_RESET.md.
const RESET_WORKFLOW_URL = 'https://github.com/Rxanasmyt/OPD-DRUG-STOCK-MANAGER/actions/workflows/reset-user-password.yml';
const APP_URL = window.location.origin + import.meta.env.BASE_URL;

export default function AdminScreen() {
  const {
    state, setAdminTab, setAuditFilter, setUserRole, editUserProfile, toggleUserActive, rejectUser, fetchTempPassword, clearTempPassword, exportAudit, roleLabelOf, toast,
    setHistoryFrom, setHistoryTo, searchHistory, clearHistorySearch, resetAllStockLedgers, resetAllQuantities,
    scanMedCountTsIssues, repairMedCountTsIssues,
  } = useApp();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | 'all'>('all');
  const [inactiveOpen, setInactiveOpen] = useState(false);
  // Edit another account's display name / department
  const [editing, setEditing] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const openEdit = (u: User) => { setEditing(u); setEditName(u.name); setEditDept(u.dept); };
  const saveEdit = async () => {
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    try { if (await editUserProfile(editing.id, { name: editName, dept: editDept })) setEditing(null); } finally { setSavingEdit(false); }
  };
  // "Forgot password" help panel: Firebase only lets a server change someone else's password, and
  // this project has no Cloud Functions — so the reset is a manually-run GitHub Action (see
  // docs/ADMIN_PASSWORD_RESET.md). This panel gives the admin the username to paste and the link.
  const [resetHelp, setResetHelp] = useState<User | null>(null);
  const [tempPw, setTempPw] = useState<{ tempPassword: string; createdAt: number } | null>(null);
  const [tempChecked, setTempChecked] = useState(false);
  const openResetHelp = (u: User | null) => { setResetHelp(u); setTempPw(null); setTempChecked(false); };
  const checkTemp = async () => {
    if (!resetHelp) return;
    const r = await fetchTempPassword(resetHelp.id);
    setTempPw(r);
    setTempChecked(true);
  };
  const copyTemp = async () => {
    if (!tempPw) return;
    try { await navigator.clipboard.writeText(tempPw.tempPassword); toast('คัดลอกรหัสชั่วคราวแล้ว'); } catch { toast('คัดลอกไม่สำเร็จ — จดรหัสจากหน้าจอแทน'); }
  };
  const dropTemp = async () => {
    if (!resetHelp) return;
    if (await clearTempPassword(resetHelp.id)) { setTempPw(null); setTempChecked(false); toast('ลบรหัสชั่วคราวออกจากระบบแล้ว'); }
  };
  const copyUsername = async () => {
    if (!resetHelp) return;
    try { await navigator.clipboard.writeText(resetHelp.username); toast('คัดลอก username แล้ว'); } catch { toast('คัดลอกไม่สำเร็จ — พิมพ์ username เอง'); }
  };
  // Real-world request: a floor-count commit kept failing with a generic error for one specific
  // med — see scanMedCountTsIssues' own doc comment (AppContext.tsx) for the root cause. `null`
  // (not yet scanned) is distinct from `[]` (scanned, nothing found), so the UI below can tell
  // "ยังไม่ได้ตรวจสอบ" from "ตรวจแล้ว ไม่พบปัญหา" instead of showing nothing either way.
  const [countTsIssues, setCountTsIssues] = useState<MedCountTsIssue[] | null>(null);
  const [scanningCountTs, setScanningCountTs] = useState(false);
  const [repairingCountTs, setRepairingCountTs] = useState(false);
  const runCountTsScan = async () => {
    setScanningCountTs(true);
    try {
      setCountTsIssues(await scanMedCountTsIssues());
    } catch (e) {
      toast((e as Error)?.message || 'ตรวจสอบไม่สำเร็จ ลองใหม่อีกครั้ง');
    } finally {
      setScanningCountTs(false);
    }
  };
  const runCountTsRepair = async () => {
    if (!countTsIssues?.length) return;
    setRepairingCountTs(true);
    try {
      // Only clear the list when the repair really landed — on failure keep it so the admin can retry.
      if (await repairMedCountTsIssues(countTsIssues)) setCountTsIssues([]);
    } finally {
      setRepairingCountTs(false);
    }
  };
  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });

  const copyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(APP_URL);
      toast('คัดลอกลิงก์แล้ว — ส่งให้เจ้าหน้าที่ใหม่ได้เลย');
    } catch {
      toast('คัดลอกไม่สำเร็จ — คัดลอกลิงก์ด้านบนด้วยตัวเองแทน');
    }
  };

  // Four lifecycle buckets (see userStatusOf): a disabled or rejected account used to sit in the
  // "รออนุมัติ" queue next to genuine new signups, with the same "อนุมัติ" button.
  const pending = state.users.filter((u) => userStatusOf(u) === 'pending').sort((a, b) => b.createdAt - a.createdAt);
  const inactiveOthers = state.users.filter((u) => { const st = userStatusOf(u); return st === 'disabled' || st === 'rejected'; }).sort((a, b) => (b.disabledAt || b.rejectedAt || b.createdAt) - (a.disabledAt || a.rejectedAt || a.createdAt));
  const approvedAll = state.users.filter((u) => u.active).sort((a, b) => a.name.localeCompare(b.name, 'th'));
  const countByRole = (r: Role) => approvedAll.filter((u) => u.role === r).length;
  // Search/role filter only narrow the "ทั้งหมด" list below — the pending queue and the role-count
  // tiles above always reflect everyone, so approving/reviewing someone waiting never
  // depends on first clearing whatever was typed into this box.
  const uq = userQuery.trim().toLowerCase();
  const approved = approvedAll
    .filter((u) => roleFilter === 'all' || u.role === roleFilter)
    .filter((u) => !uq || u.name.toLowerCase().includes(uq) || u.username.toLowerCase().includes(uq));
  const activity = userActivityByName(state.authLog, state.txs);
  const STALE_MS = 30 * 24 * 3600 * 1000;

  // The live subscriptions only carry the most recent 300 (kept small on purpose, for a
  // real-time "recent activity" feed) — a date-range search below queries Firestore directly
  // instead, so any point in history is always reachable, not just the last ~300 events.
  const isHistory = state.historyResults !== null;
  const liveEntries = [
    ...state.authLog,
    ...state.txs.map((x) => ({ type: x.type, by: x.by, ts: x.ts, loc: x.loc, note: (x.name ? x.name + ' — ' : '') + (x.note || '') + (x.qty != null ? ' (' + (x.qty > 0 ? '+' : '') + x.qty + ' ' + (x.unit || '') + ')' : '') })),
  ];
  const baseEntries = isHistory ? state.historyResults! : liveEntries;
  const filtered = baseEntries
    .filter((e) => (state.auditFilter === 'all' ? true : state.auditFilter === 'users' ? USER_TYPES.includes(e.type) : !USER_TYPES.includes(e.type)))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, isHistory ? 300 : 80);

  // Bug fix: this whole screen (user approval/role management + audit log) is admin-only by
  // design — MoreScreen only ever shows its nav entry to an admin — but unlike MedsScreen/
  // SettingsScreen (both similarly admin-gated features) it had no equivalent guard of its own,
  // relying entirely on that nav entry staying hidden. Firestore rules still block the actual
  // writes server-side, but a non-admin who reached this screen some other way (a stale bookmark,
  // a future deep link) would see a fully interactive-looking user-management UI where every
  // button click just silently round-trips and fails — same fix pattern as MedsScreen's !canEdit.
  if (state.role !== 'admin') {
    return (
      <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
        <div style={{ fontSize: 12.5, color: 'var(--amber-ink)', background: 'var(--amber-bg)', borderRadius: 10, padding: '10px 12px' }}>เข้าหน้านี้ไม่ได้ — การจัดการผู้ใช้และ Audit log สงวนไว้สำหรับ Admin เท่านั้น</div>
      </div>
    );
  }

  return (
    <div style={{ animation: 'fade .18s' }}>
      {/* Bug fix (audit finding — tap-target sweep): 38px undershoots the ≥44px touch-target
          convention every other tab/chip row in this app follows (e.g. AUDIT_FILTERS' own
          chips below use the unmodified 40px .chip default, closer but still short — this
          bumps both the primary nav tabs here to the full 44px since they're the most-tapped
          control on this screen). */}
      {/* Bug fix: .scroll-fade-x pairs its -20px margin with its own 20px left padding; an inline `padding` here overrode the padding only, so the
          first tab started off the left edge of the screen. The bar keeps the padding, the scrolling row sits inside it. */}
      <div style={{ padding: '12px 14px 10px' }} className="sticky-bar">
        <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, overflowX: 'auto' }}>
          {ADMIN_TABS.map(([t, label]) => (
            <button key={t} className="chip" style={{ ...chip(state.adminTab === t), minHeight: 44 }} onClick={() => setAdminTab(t)}>
              {label}{t === 'users' && pending.length > 0 ? ` (${pending.length})` : ''}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding: '12px 14px 24px' }}>
        {state.adminTab === 'users' && (
          <>
            <div className="grid-2 tablet-4 stagger" style={{ marginBottom: 16 }}>
              {(['admin', 'pharm', 'tech'] as Role[]).map((r) => (
                <div key={r} className="stat-tile" style={{ position: 'relative', overflow: 'hidden', border: 0, borderRadius: 16, padding: '12px 13px', background: ROLE_GRADIENT[r], boxShadow: 'var(--shadow-md)' }}>
                  <div className="tile-sheen" />
                  <div className="tile-shimmer" />
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,.88)', marginBottom: 3 }}>{roleLabelOf(r)}</div>
                  <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1, color: '#fff' }}>{countByRole(r)}</div>
                  <div style={{ fontSize: 11.5, marginTop: 3, color: 'rgba(255,255,255,.72)' }}>บัญชี</div>
                </div>
              ))}
              <div className="stat-tile" style={{ position: 'relative', overflow: 'hidden', border: 0, borderRadius: 16, padding: '12px 13px', background: 'var(--grad-brand)', boxShadow: 'var(--shadow-md)' }}>
                <div className="tile-sheen" />
                <div className="tile-shimmer" />
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,.88)', marginBottom: 3 }}>ทั้งหมด</div>
                <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1, color: '#fff' }}>{approvedAll.length}</div>
                <div style={{ fontSize: 11.5, marginTop: 3, color: 'rgba(255,255,255,.72)' }}>บัญชีที่ใช้งานอยู่</div>
              </div>
            </div>

            {/* ชวนทีมเข้าระบบ — ก่อนหน้านี้ไม่มีทางไหนในแอพช่วยชวนคนอื่นเข้าระบบเลยนอกจากบอก URL
                ปากเปล่า ปุ่มนี้ให้ลิงก์คัดลอกได้ + QR ให้สแกนตรงจากมือถือ ไปจบที่หน้า login เดิม
                (ยังต้องกดแท็บ "สมัครสมาชิก" เอง — แอพนี้ไม่มี URL routing ให้ลิงก์ไปหน้าย่อยตรงๆ)
                แต่ตัดขั้นตอน "ต้องรู้/พิมพ์ URL เอง" ออกไปได้ */}
            <div className="card" style={{ padding: 13, marginBottom: 16 }}>
              <button
                onClick={() => setInviteOpen((o) => !o)}
                style={{ width: '100%', border: 0, background: 'transparent', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', padding: 0 }}
              >
                <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--green-tint)', color: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Glyph e="👥" size={20} /></span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600 }}>เชิญผู้ใช้ใหม่</span>
                  <span className="muted" style={{ display: 'block', fontSize: 11.5, marginTop: 1 }}>คัดลอกลิงก์หรือให้สแกน QR ไปหน้าสมัครสมาชิก</span>
                </span>
                <span aria-hidden="true" style={{ color: 'var(--muted)', fontSize: 13, flex: 'none' }}>{inviteOpen ? '▲' : '▾'}</span>
              </button>
              {inviteOpen && (
                <div style={{ marginTop: 13, paddingTop: 13, borderTop: '1px solid var(--border-soft)', display: 'flex', gap: 13, alignItems: 'center', animation: 'fade .18s var(--ease-out)' }}>
                  <div style={{ flex: 'none', padding: 6, background: '#fff', borderRadius: 8, border: '1px solid var(--border-soft)' }}>
                    <QrCode value={APP_URL} size={84} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 8 }}>
                      ให้เจ้าหน้าที่ใหม่สแกน QR นี้ หรือเปิดลิงก์ด้านล่าง แล้วกดแท็บ "สมัครสมาชิก" — สมัครแล้วต้องรอเภสัชกร/Admin อนุมัติและกำหนดบทบาทก่อนจึงเข้าใช้งานได้
                    </div>
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                      <code style={{ flex: '1 1 auto', minWidth: 0, fontSize: 11, background: 'var(--bg-subtle)', border: '1px solid var(--border-soft)', borderRadius: 8, padding: '7px 9px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{APP_URL}</code>
                      {/* Bug fix (dark-mode legibility): className="btn-primary" instead of a hardcoded
                          color: '#fff' — dark mode's --green is a bright teal, not the dark teal light
                          mode uses, so white text on it comes out at ~1.7:1 contrast (WCAG AA needs
                          4.5:1). .btn-primary already themes its text via --ink-soft, which flips to a
                          near-black in dark mode for exactly this reason — every ad-hoc button below in
                          this pass gets the same fix. */}
                      {/* Bug fix (audit finding — tap-target sweep): 34px → 44px, below the
                          ≥44px touch-target convention used elsewhere on this screen. */}
                      <button onClick={copyInviteLink} className="btn-primary" style={{ flex: 'none', padding: '8px 13px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 44 }}>คัดลอกลิงก์</button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <BottomSheet open={!!editing} onClose={() => setEditing(null)} title={editing ? 'แก้ไขข้อมูลบัญชี @' + editing.username : undefined}>
              {editing && (() => {
                const nm = normalizeDisplayName(editName);
                const clash = state.users.find((x) => x.id !== editing.id && displayNameKey(x.name) === displayNameKey(nm));
                const bad = nm.length < 2 || nm.length > 60 || normalizeDisplayName(editDept).length < 1 || !!clash;
                const depts = Array.from(new Set(state.users.map((x) => x.dept).filter(Boolean)));
                return (
                  <div style={{ paddingBottom: 6 }}>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>ชื่อที่แสดงในแอป</label>
                    <input value={editName} onChange={(e) => setEditName(e.target.value)} aria-label="ชื่อที่แสดงในแอป" maxLength={80} placeholder="เช่น ภก.สมชาย ใจดี" style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 16, minHeight: 46 }} />
                    {clash && <div role="alert" style={{ color: 'var(--red)', fontSize: 12, marginTop: 4 }}>มีบัญชีอื่นใช้ชื่อนี้อยู่แล้ว (@{clash.username}) — ใช้ชื่อซ้ำไม่ได้</div>}
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, margin: '12px 0 4px' }}>แผนก / หน่วยงาน</label>
                    <input value={editDept} onChange={(e) => setEditDept(e.target.value)} aria-label="แผนก / หน่วยงาน" list="admin-dept-list" maxLength={60} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 16, minHeight: 46 }} />
                    <datalist id="admin-dept-list">{depts.map((d) => <option key={d} value={d} />)}</datalist>
                    <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 10 }}>
                      ใช้ชื่อรูปแบบเดียวกันทั้งทีม (เช่น คำนำหน้า + ชื่อ + นามสกุล) · ชื่อใหม่ใช้กับรายการที่ทำต่อจากนี้ รายการเก่าในประวัติยังแสดงชื่อเดิม แต่ตัวเลขกิจกรรมของบัญชีนี้รวมให้ · username (@{editing.username}) ใช้เข้าสู่ระบบ ไม่เปลี่ยนตาม
                      {editing.previousNames && editing.previousNames.length > 0 && <div style={{ marginTop: 4 }}>ชื่อเดิมที่เคยใช้: {editing.previousNames.join(', ')}</div>}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                      <button type="button" onClick={() => setEditing(null)} className="btn-outline" style={{ flex: 1, minHeight: 46, borderRadius: 10, fontSize: 14, fontWeight: 600 }}>ยกเลิก</button>
                      <button type="button" data-testid="save-user-edit" onClick={() => void saveEdit()} disabled={bad || savingEdit} className="btn-primary" style={{ flex: 2, minHeight: 46, borderRadius: 10, fontSize: 14, fontWeight: 700 }}>{savingEdit ? 'กำลังบันทึก…' : 'บันทึก'}</button>
                    </div>
                  </div>
                );
              })()}
            </BottomSheet>

            {resetHelp && (
              <div role="dialog" aria-label="วิธีรีเซ็ตรหัสผ่าน" className="card" style={{ padding: 13, marginBottom: 16, border: '1px solid var(--amber)', background: 'var(--amber-bg)', animation: 'fade .18s var(--ease-out)' }} data-testid="reset-help">
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--amber-ink)', marginBottom: 6 }}>{iconText('🔑 รีเซ็ตรหัสผ่านของ ')}{resetHelp.name} (@{resetHelp.username})</div>
                <ol style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 12, lineHeight: 1.75, color: 'var(--amber-ink)' }}>
                  <li>กด "เปิดหน้ารีเซ็ต" ด้านล่าง (ต้องล็อกอิน GitHub ที่มีสิทธิ์ใน repo นี้)</li>
                  <li>กด <b>Run workflow</b> แล้วกรอก username: <code style={{ background: 'var(--bg-card)', padding: '1px 6px', borderRadius: 6, userSelect: 'all' }}>{resetHelp.username}</code></li>
                  <li>รอ ~1 นาทีให้รันเสร็จ แล้วกลับมากด <b>ดูรหัสชั่วคราว</b> ด้านล่าง (รหัสไม่แสดงบน GitHub เพราะ repo เป็น public — เห็นได้เฉพาะ Admin ในแอพนี้)</li>
                  <li>แจ้งรหัสให้ผู้ใช้โดยตรง → ผู้ใช้เข้าด้วยรหัสชั่วคราว แอพจะบังคับให้ตั้งรหัสใหม่ของตัวเอง</li>
                  <li>แจ้งแล้วกด <b>ลบรหัสนี้ออก</b></li>
                </ol>
                {tempPw && (
                  <div style={{ margin: '0 0 8px', padding: 10, borderRadius: 10, background: 'var(--bg-card)' }} data-testid="temp-password">
                    <code style={{ fontSize: 20, fontWeight: 800, letterSpacing: '.08em', userSelect: 'all' }}>{tempPw.tempPassword}</code>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <button onClick={copyTemp} className="btn-primary" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>คัดลอก</button>
                      <button onClick={() => void dropTemp()} className="btn-danger" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>ลบรหัสนี้ออก (แจ้งผู้ใช้แล้ว)</button>
                    </div>
                  </div>
                )}
                {tempChecked && !tempPw && <div style={{ fontSize: 11.5, color: 'var(--amber-ink)', marginBottom: 8 }}>ยังไม่พบรหัสชั่วคราว — รอให้ workflow รันเสร็จ (~1 นาที) แล้วกดใหม่</div>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a href={RESET_WORKFLOW_URL} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ minHeight: 44, padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>เปิดหน้ารีเซ็ต (GitHub) ↗</a>
                  <button onClick={() => void checkTemp()} className="btn-outline" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>ดูรหัสชั่วคราว</button>
                  <button onClick={copyUsername} className="btn-outline" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>คัดลอก username</button>
                  <button onClick={() => openResetHelp(null)} className="btn-outline" style={{ minHeight: 44, padding: '8px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600 }}>ปิด</button>
                </div>
              </div>
            )}

            {pending.length > 0 && (
              <>
                <div style={{ fontSize: 13.5, fontWeight: 700, margin: '0 2px 8px', color: 'var(--amber-ink)' }}>{iconText('🔔 รออนุมัติ')} ({pending.length})</div>
                <div className="card stagger" style={{ overflow: 'hidden', marginBottom: 16, borderColor: 'var(--amber)', boxShadow: '0 0 0 1px var(--amber) inset' }}>
                  {pending.map((u) => <PendingRow key={u.id} u={u} onApprove={() => toggleUserActive(u.id)} onReject={() => rejectUser(u.id)} roleLabelOf={roleLabelOf} />)}
                </div>
              </>
            )}

            <div style={{ fontSize: 13.5, fontWeight: 600, margin: '0 2px 8px' }}>
              บัญชีผู้ใช้งานทั้งหมด ({approvedAll.length}{uq || roleFilter !== 'all' ? ` · พบ ${approved.length}` : ''})
            </div>
            {/* Only worth showing once the list is actually long enough to need it — a single
                admin account (or a small handful) has nothing to search for, and an empty
                search box above one row would just be visual noise on day one. */}
            {approvedAll.length > 5 && (
              <SearchInput value={userQuery} onChange={setUserQuery} placeholder="ค้นหาชื่อหรือ username" style={{ marginBottom: 9 }} />
            )}
            {approvedAll.length > 3 && (
              <div role="group" aria-label="กรองตามบทบาท" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 9 }}>
                {(['all', ...ROLES] as const).map((r) => (
                  <button key={r} type="button" aria-pressed={roleFilter === r} className="chip" onClick={() => setRoleFilter(r)} style={{ ...chip(roleFilter === r), minHeight: 36 }}>
                    {r === 'all' ? 'ทุกบทบาท' : roleLabelOf(r)}{r !== 'all' ? ' (' + countByRole(r) + ')' : ''}
                  </button>
                ))}
              </div>
            )}
            {countByRole('admin') >= 2 && (
              <div data-testid="admin-summary" style={{ marginBottom: 9, padding: '9px 12px', borderRadius: 10, background: 'var(--red-bg)', color: 'var(--red)', fontSize: 12, lineHeight: 1.65 }}>
                <b>Admin ที่ใช้งานอยู่ {countByRole('admin')} บัญชี:</b> {approvedAll.filter((u) => u.role === 'admin').map((u) => u.name + (u.id === state.myUid ? ' (คุณ)' : '')).join(' · ')}
                <div style={{ color: 'var(--ink)', opacity: 0.8 }}>ถอนสิทธิ์บัญชีที่ไม่จำเป็นได้โดยกดปุ่มบทบาทอื่นในการ์ดของบัญชีนั้น (ต้องเหลือ Admin อย่างน้อย 1 คนเสมอ)</div>
              </div>
            )}
            <div className="card stagger" style={{ overflow: 'hidden' }}>
              {approved.map((u) => {
                const isMe = u.id === state.myUid;
                return (
                  <div key={u.id} style={{ padding: '12px 13px', borderBottom: '1px solid var(--border-soft)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 9 }}>
                      <div style={{ width: 34, height: 34, borderRadius: '50%', background: ROLE_BG[u.role], color: ROLE_COLOR[u.role], display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13.5, fontWeight: 700, flex: 'none' }}>
                        {initialsOf(u.name)}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</span>
                          {isMe && <Badge flexNone size={11} color="var(--green)" bg="var(--green-tint)">คุณ</Badge>}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>@{u.username} · {u.dept}</div>
                      </div>
                      <span style={{ flex: 'none', fontSize: 11, color: 'var(--green)', textAlign: 'right' }}>
                        {u.lastLogin ? thDate(u.lastLogin) : 'ยังไม่เคยเข้าระบบ'}
                      </span>
                    </div>
                    <UserActivityLine u={u} act={activityForUser(activity, u)} staleMs={STALE_MS} />
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                      {ROLES.map((r) => {
                        const active = u.role === r;
                        // Bug fix (audit finding — tap-target sweep): 38px → 44px, same gap as
                        // the admin tabs and invite-link button above on this screen.
                        return <button key={r} onClick={() => setUserRole(u.id, r)} style={{ flex: '1 1 76px', border: active ? '1px solid ' + ROLE_COLOR[r] : '1px solid var(--border)', background: active ? ROLE_BG[r] : 'var(--bg-card)', color: active ? ROLE_COLOR[r] : 'var(--ink)', padding: '8px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 44 }}>{roleLabelOf(r)}</button>;
                      })}
                      {/* Bug fix (real-world confusion): a bare "⏻" icon has no visible label on
                          mobile — title/tooltip only shows on hover, which a touchscreen never
                          triggers — so this destructive-ish action (deactivates someone else's
                          account) used to be unreadable at a glance. Text label now, not just
                          an icon; aria-label kept for screen readers. */}
                      <button type="button" data-testid={'edit-user-' + u.username} onClick={() => openEdit(u)} aria-label={'แก้ไขชื่อและแผนก ' + u.name} className="btn-outline" style={{ flex: '1 1 100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px 12px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>
                        <span aria-hidden="true">{iconText('✏️')}</span> แก้ไขชื่อ / แผนก
                      </button>
                      {!isMe && (
                        <button onClick={() => openResetHelp(u)} aria-label={'รีเซ็ตรหัสผ่าน ' + u.name} className="btn-outline" style={{ flex: '1 1 100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 44, marginTop: 4 }}>
                          <span aria-hidden="true">{iconText('🔑')}</span> รีเซ็ตรหัสผ่าน (ลืมรหัส)
                        </button>
                      )}
                      <button onClick={() => toggleUserActive(u.id)} title="ปิดใช้งานบัญชี" aria-label={'ปิดใช้งานบัญชี ' + u.name} className="btn-danger" style={{ flex: '1 1 100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 4px', borderRadius: 9, fontSize: 12, fontWeight: 600, minHeight: 44, marginTop: 4 }}>
                        <span aria-hidden="true">⏻</span> ปิดใช้งานบัญชี
                      </button>
                    </div>
                  </div>
                );
              })}
              {approved.length === 0 && (
                <EmptyState icon="👤" title={uq || roleFilter !== 'all' ? 'ไม่พบผู้ใช้ที่ค้นหา' : 'ยังไม่มีผู้ใช้งานที่อนุมัติแล้ว'} sub={uq || roleFilter !== 'all' ? 'ลองเปลี่ยนตัวกรองหรือพิมพ์ให้สั้นลง' : undefined} />
              )}
            </div>

            {inactiveOthers.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <button type="button" aria-expanded={inactiveOpen} onClick={() => setInactiveOpen((o) => !o)} className="btn-outline" style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '11px 13px', borderRadius: 11, fontSize: 13, fontWeight: 600, minHeight: 44 }}>
                  <span>⏻ ปิดใช้งาน / ปฏิเสธแล้ว ({inactiveOthers.length})</span>
                  <span aria-hidden="true">{inactiveOpen ? '▲' : '▾'}</span>
                </button>
                {inactiveOpen && (
                  <div className="card" style={{ overflow: 'hidden', marginTop: 8, animation: 'fade .18s var(--ease-out)' }}>
                    {inactiveOthers.map((u) => {
                      const rejected = userStatusOf(u) === 'rejected';
                      const when = rejected ? u.rejectedAt : u.disabledAt;
                      return (
                        <div key={u.id} style={{ padding: '12px 13px', borderBottom: '1px solid var(--border-soft)', display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</span>
                              <Badge flexNone size={11} color={rejected ? 'var(--amber-ink)' : 'var(--red)'} bg={rejected ? 'var(--amber-bg)' : 'var(--red-bg)'}>{rejected ? 'ปฏิเสธ' : 'ปิดใช้งาน'}</Badge>
                            </div>
                            <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>@{u.username} · {u.dept} · {roleLabelOf(u.role)}{when ? ' · ' + thDate(when) : ''}</div>
                            {rejected && u.rejectReason && <div className="muted" style={{ fontSize: 11, marginTop: 1 }}>เหตุผล: {u.rejectReason}</div>}
                          </div>
                          <button onClick={() => toggleUserActive(u.id)} aria-label={(rejected ? 'อนุมัติ ' : 'เปิดใช้งานอีกครั้ง ') + u.name} className="btn-primary" style={{ flex: 'none', padding: '9px 13px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>{rejected ? 'อนุมัติ' : 'เปิดใช้งาน'}</button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Admin-only, sits apart from the routine account-management UI above (own red
                heading, own red-bordered cards) so it reads as a distinct, dangerous category
                rather than just another row in the list — the actual double-confirmation
                (confirmAsync + a typed "RESET") lives in each action itself, AppContext.tsx. */}
            {state.role === 'admin' && (
              <>
                {/* Real-world request: a floor-count commit kept failing for one specific med
                    with no clue why — see scanMedCountTsIssues' own doc comment
                    (AppContext.tsx) for the root cause this traces to. Styled neutral/green
                    (not the red danger-zone block below) since this is read-only until the
                    person explicitly taps "ซ่อมแซม", unlike a reset that destroys data the
                    moment it's tapped. */}
                <div style={{ fontSize: 13.5, fontWeight: 600, margin: '20px 2px 8px' }}>ตรวจสอบข้อมูลยา</div>
                <div className="card" style={{ padding: 13, marginBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>ตรวจสอบและซ่อมแซมข้อมูลวันที่นับสต็อกที่เสีย</div>
                  <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
                    ใช้เมื่อนับสต็อกหน้างาน/substock ของยาตัวใดตัวหนึ่งแล้วขึ้น "บันทึกไม่สำเร็จ" ซ้ำๆ — สแกนหายาที่มีข้อมูลวันที่นับ (lastCountTs/lastSubCountTs) เสียอยู่ในฐานข้อมูล (สาเหตุที่พบได้จริง: ค่าที่กู้คืนมาจาก snapshot ก่อนรีเซ็ตเก่า) ซึ่งทำให้บันทึกการนับของยาตัวนั้นไม่ได้เลยจนกว่าจะซ่อมแซม
                  </div>
                  <button
                    onClick={runCountTsScan}
                    disabled={scanningCountTs}
                    style={{ width: '100%', border: '1px solid var(--green)', background: 'var(--bg-card)', color: 'var(--green)', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: scanningCountTs ? 0.7 : 1 }}
                  >
                    {scanningCountTs ? 'กำลังตรวจสอบ…' : 'ตรวจสอบยาทุกตัว'}
                  </button>
                  {countTsIssues !== null && (
                    countTsIssues.length === 0 ? (
                      <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, padding: '9px 11px', background: 'var(--green-tint)', borderRadius: 9 }}>
                        <span style={{ fontSize: 13 }}>✓</span>
                        <span style={{ fontSize: 12, color: 'var(--green)', fontWeight: 600 }}>ไม่พบยาที่มีข้อมูลเสีย</span>
                      </div>
                    ) : (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--red)', marginBottom: 6 }}>พบ {countTsIssues.length} รายการที่มีข้อมูลเสีย</div>
                        <div style={{ border: '1px solid var(--border-soft)', borderRadius: 9, overflow: 'hidden', marginBottom: 8 }}>
                          {countTsIssues.map((it) => (
                            <div key={it.medId} style={{ padding: '7px 10px', borderBottom: '1px solid var(--border-soft)', fontSize: 11.5 }}>
                              {it.medName}
                              <span className="muted" style={{ marginLeft: 6 }}>
                                ({[it.badLastCountTs && 'lastCountTs', it.badLastSubCountTs && 'lastSubCountTs'].filter(Boolean).join(', ')})
                              </span>
                            </div>
                          ))}
                        </div>
                        <button
                          onClick={runCountTsRepair}
                          disabled={repairingCountTs}
                          className="btn-primary"
                          style={{ width: '100%', padding: '10px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 40, opacity: repairingCountTs ? 0.7 : 1 }}
                        >
                          {repairingCountTs ? 'กำลังซ่อมแซม…' : 'ซ่อมแซมทั้งหมด (' + countTsIssues.length + ' รายการ)'}
                        </button>
                      </div>
                    )
                  )}
                </div>

                <div style={{ fontSize: 13.5, fontWeight: 600, margin: '20px 2px 8px', color: 'var(--red)' }}>เครื่องมือระบบ — ใช้ด้วยความระมัดระวัง</div>
                <div className="card" style={{ padding: 13, borderColor: 'var(--red)', marginBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>รีเซ็ตจำนวนยาทุกตัวเป็น 0</div>
                  <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
                    ตั้งยอดหน้างานของยา<b>ทุกตัวเป็น 0</b> และลบ lot ทั้งหมดใน substock (ทำให้ยอด substock เป็น 0 ไปด้วย) —
                    <b>ชื่อยา รหัส หน่วย ราคา par และชั้นวางไม่เปลี่ยนแปลง</b> เหมาะสำหรับตอนที่ยอดจำนวนในระบบยังเป็นแค่ข้อมูลตัวอย่าง
                    ยังไม่ใช่ของจริง ต้องนับสต็อกจริงแล้วกรอกใหม่ทั้งหมดหลังรีเซ็ต — ย้อนกลับไม่ได้
                  </div>
                  <button
                    onClick={resetAllQuantities}
                    disabled={!!state.busy['resetAllQuantities']}
                    style={{ width: '100%', border: '1px solid var(--red)', background: 'var(--red-bg)', color: 'var(--red)', padding: '11px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 44, opacity: state.busy['resetAllQuantities'] ? 0.7 : 1 }}
                  >
                    {state.busy['resetAllQuantities'] ? 'กำลังรีเซ็ต…' : 'รีเซ็ตจำนวนยาทุกตัวเป็น 0'}
                  </button>
                </div>
                <div className="card" style={{ padding: 13, borderColor: 'var(--red)' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>รีเซ็ตบัตรสต็อกยาทุกตัว</div>
                  <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginBottom: 10 }}>
                    ลบประวัติธุรกรรม (รับเข้า/เติมหน้างาน/ปรับยอด/ตัดหมดอายุ/นำเข้า HOSxP ฯลฯ) ของยา<b>ทุกตัวถาวร</b> เพื่อเริ่มต้นระบบใหม่
                    — ยอดคงเหลือปัจจุบัน (หน้างาน/substock) จะ<b>ไม่เปลี่ยนแปลง</b> แต่บัตรสต็อก รายงาน และสถิติที่คำนวณจากประวัติจะว่างเปล่าทั้งหมด
                    ใช้เฉพาะตอนเริ่มต้นใช้งานระบบจริงครั้งแรกเท่านั้น — ย้อนกลับไม่ได้
                  </div>
                  <button
                    onClick={resetAllStockLedgers}
                    disabled={!!state.busy['resetAllStockLedgers']}
                    style={{ width: '100%', border: '1px solid var(--red)', background: 'var(--red-bg)', color: 'var(--red)', padding: '11px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, minHeight: 44, opacity: state.busy['resetAllStockLedgers'] ? 0.7 : 1 }}
                  >
                    {state.busy['resetAllStockLedgers'] ? 'กำลังรีเซ็ต…' : 'รีเซ็ตบัตรสต็อกยาทุกตัว'}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {state.adminTab === 'audit' && (
          <>
            <div className="card" style={{ padding: 12, marginBottom: 13 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>ค้นหาย้อนหลังตามช่วงวันที่</div>
              <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 9 }}>รายการล่าสุดด้านล่างแสดงเฉพาะ ~300 รายการล่าสุดเพื่อความไว — ค้นหาช่วงวันที่เพื่อดูรายการเก่ากว่านั้นได้เสมอ ไม่ว่าจะผ่านมานานแค่ไหน</div>
              <div className="grid-2" style={{ marginBottom: 9 }}>
                <label>
                  <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>จากวันที่</span>
                  <input type="date" value={state.historyFrom} onChange={(e) => setHistoryFrom(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
                </label>
                <label>
                  <span className="muted" style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>ถึงวันที่</span>
                  <input type="date" value={state.historyTo} onChange={(e) => setHistoryTo(e.target.value)} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 8px', fontSize: 16, minHeight: 40 }} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={searchHistory} disabled={state.historyLoading} className="btn-primary" style={{ flex: 1, padding: 10, borderRadius: 9, fontSize: 13, fontWeight: 600, minHeight: 40 }}>
                  {state.historyLoading ? 'กำลังค้นหา…' : 'ค้นหา'}
                </button>
                {isHistory && (
                  <button onClick={clearHistorySearch} style={{ flex: 'none', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: '10px 14px', borderRadius: 9, fontSize: 13, minHeight: 40 }}>กลับไปดูล่าสุด</button>
                )}
              </div>
            </div>

            <div className="scroll-fade-x" style={{ display: 'flex', gap: 7, marginBottom: 11, overflowX: 'auto', paddingBottom: 2 }}>
              {AUDIT_FILTERS.map(([f, label]) => (
                <button key={f} className="chip" style={chip(state.auditFilter === f)} onClick={() => setAuditFilter(f)}>{label}</button>
              ))}
            </div>
            <button onClick={exportAudit} className="btn-outline" style={{ width: '100%', padding: 12, borderRadius: 11, fontSize: 14, fontWeight: 600, minHeight: 46, marginBottom: 12 }}>↓ Export CSV — audit_log.csv (ประวัติทั้งหมด)</button>
            {isHistory && (
              <div className="muted" style={{ fontSize: 11.5, marginBottom: 9 }}>ผลค้นหา {thDate(new Date(state.historyFrom).getTime())} – {thDate(new Date(state.historyTo).getTime())} · {filtered.length} รายการ{filtered.length === 300 ? '+ (แสดงสูงสุด 300 รายการ ลองย่อช่วงวันที่)' : ''}</div>
            )}
            {/* Bug fix: this used to be inferred from filtered.length === 300 — the count AFTER
                auditFilter narrows by type — but searchHistory's own 1500-record cap
                (AppContext.tsx) applies to the RAW date-range search BEFORE any type filter.
                A search that hit that cap could filter down to well under 300 of one type,
                showing no warning at all even though older records of that exact type may have
                been silently dropped. state.historyTruncated is set once per search,
                independent of the type filter, so this warning survives switching tabs. */}
            {isHistory && state.historyTruncated && (
              <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--amber-ink)', background: 'var(--amber-bg)', border: '1px solid var(--amber-border)', borderRadius: 9, padding: '8px 10px', marginBottom: 9 }}>
                {iconText('⚠ ช่วงวันที่นี้มีรายการมากกว่าที่ระบบแสดงได้ (แสดงเฉพาะ 1,500 รายการล่าสุด) — รายการที่เก่ากว่านั้นในช่วงนี้อาจไม่ถูกนับรวม ไม่ว่าจะกรองด้วยตัวกรองไหนก็ตาม ลองย่อช่วงวันที่ให้แคบลงเพื่อดูให้ครบ')}
              </div>
            )}
            <div className="card stagger" style={{ overflow: 'hidden' }}>
              {filtered.map((e, i) => (
                <div key={i} style={{ padding: '10px 13px', borderBottom: '1px solid var(--border-soft)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: USER_TYPES.includes(e.type) ? 'var(--muted)' : 'var(--green)' }}>{typeLabelOf(e)}</span>
                    <span className="muted" style={{ fontSize: 11, flex: 'none' }}>{thDate(e.ts)} {thTime(e.ts)}</span>
                  </div>
                  <div style={{ fontSize: 12.5, marginTop: 2, lineHeight: 1.4 }}>{e.note}</div>
                  <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>โดย {e.by}</div>
                </div>
              ))}
              {filtered.length === 0 && (
                <EmptyState
                  icon="📜"
                  title={isHistory ? 'ไม่มีรายการในช่วงวันที่นี้' : 'ไม่มีรายการในตัวกรองนี้'}
                  sub={isHistory ? 'ลองขยายช่วงวันที่ให้กว้างขึ้น' : 'ลองสลับตัวกรองด้านบน หรือค้นหาย้อนหลังตามช่วงวันที่'}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PendingRow({ u, onApprove, onReject, roleLabelOf }: { u: User; onApprove: () => void; onReject: () => void; roleLabelOf: (r: Role) => string }) {
  return (
    <div style={{ padding: '12px 13px', borderBottom: '1px solid var(--border-soft)', display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3 }}>{u.name}</div>
        <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>@{u.username} · {u.dept} · สมัครเป็น{roleLabelOf(u.role)}</div>
        {/* Bug fix (informed-decision gap): this list is explicitly sorted by createdAt (newest
            first — see the sort just above where this row is used) but never showed it, even
            though thDate/thTime are already imported and used elsewhere in this same file for
            the exact same purpose (lastLogin, audit entries). An admin approving from this list
            had no way to tell a fresh signup apart from one that's sat unapproved for weeks. */}
        <div className="muted" style={{ fontSize: 11, marginTop: 1 }}>สมัครเมื่อ {thDate(u.createdAt)} {thTime(u.createdAt)}</div>
      </div>
      <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button onClick={onApprove} aria-label={'อนุมัติ ' + u.name} className="btn-primary" style={{ padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>อนุมัติ</button>
        <button onClick={onReject} aria-label={'ปฏิเสธ ' + u.name} className="btn-danger" style={{ padding: '9px 14px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, minHeight: 44 }}>ปฏิเสธ</button>
      </div>
    </div>
  );
}

/** Recent-activity line under a user's name. Counts come from the live (capped) logs, so they
 * describe the recent window — labelled as such rather than implying all-time totals. */
function UserActivityLine({ u, act, staleMs }: { u: User; act: { logins: number; actions: number; lastActionTs: number | null } | undefined; staleMs: number }) {
  const stale = !u.lastLogin || Date.now() - u.lastLogin > staleMs;
  return (
    <div className="muted" style={{ fontSize: 11, margin: '-3px 0 8px 44px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <span>เข้าระบบ {act?.logins ?? 0} ครั้ง · ทำรายการ {act?.actions ?? 0} รายการ (ในประวัติล่าสุด)</span>
      {act?.lastActionTs ? <span>ล่าสุด {thDate(act.lastActionTs)} {thTime(act.lastActionTs)}</span> : null}
      {stale && <Badge flexNone size={11} color="var(--amber-ink)" bg="var(--amber-bg)">{u.lastLogin ? 'ไม่ได้เข้าระบบเกิน 30 วัน' : 'ยังไม่เคยเข้าระบบ'}</Badge>}
    </div>
  );
}
