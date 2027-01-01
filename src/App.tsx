import { MENU, TAB } from './navLabels';
import { NetWait } from './components/NetWait';
import { DropAnywhere } from './components/DropAnywhere';
import ReconcileReminder from './components/ReconcileReminder';
import LoginArt from './components/LoginArt';
import { Glyph } from './components/Glyph';
import { revealTheme } from './utils/revealTheme';
import { useWide } from './utils/useWide';
import { moreMenuGroups } from './moreMenu';
import { SideRail } from './components/SideRail';
import { CommandPalette, type PalettePage } from './components/CommandPalette';
import AppIcon from './components/AppIcon';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from './store/AppContext';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';
import LoginScreen from './screens/LoginScreen';
import ForcePasswordScreen from './screens/ForcePasswordScreen';
import HomeScreen from './screens/HomeScreen';
import TransferScreen from './screens/TransferScreen';
import TConfirmScreen from './screens/TConfirmScreen';
import DoneScreen from './screens/DoneScreen';
import ReceiveScreen from './screens/ReceiveScreen';
import MoreScreen from './screens/MoreScreen';
import SyncPaused from './components/SyncPaused';
import Toast from './components/Toast';
import ConfirmDialog from './components/ConfirmDialog';
import PromptDialog from './components/PromptDialog';
import UpdateBanner from './components/UpdateBanner';
import IdleLogoutWarning from './components/IdleLogoutWarning';
import { SkeletonHome, SkeletonScreen } from './components/Skeleton';
import { ContextBar } from './components/ContextBar';
import type { Screen } from './types';
import { captureReturnsDeepLink, hasReturnsDeepLink, captureDashDeepLink, hasDashDeepLink } from './utils/deepLink';

captureDashDeepLink(); // ?r=dash&k=…&p=… — the executive returns dashboard link, parked until sign-in
captureReturnsDeepLink(); // ?r=returns&m=YYYY-MM&v=… from the LINE monthly report — parked until sign-in

// Code-split the screens that aren't part of the hot day-to-day path (settings, admin,
// reports, labels/QR, reconcile, count, adjust) — these pull in extra weight (qrcode, jsqr
// for the labels screen especially) that shouldn't sit in the initial bundle a phone has to
// download and parse before it can even show the login/home screen.
const AdjustScreen = lazy(() => import('./screens/AdjustScreen'));
const ReportScreen = lazy(() => import('./screens/ReportScreen'));
const LabelsScreen = lazy(() => import('./screens/LabelsScreen'));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen'));
const CountScreen = lazy(() => import('./screens/CountScreen'));
const ReconcileScreen = lazy(() => import('./screens/ReconcileScreen'));
const ReqCountScreen = lazy(() => import('./screens/ReqCountScreen'));
const RefillSheetScreen = lazy(() => import('./screens/RefillSheetScreen'));
const AdminScreen = lazy(() => import('./screens/AdminScreen'));
const MedsScreen = lazy(() => import('./screens/MedsScreen'));
const SubstockCardScreen = lazy(() => import('./screens/SubstockCardScreen'));
// jsqr (camera decode) only matters once someone actually opens the scanner
const QrModal = lazy(() => import('./components/QrModal'));
const ScanConfirmSheet = lazy(() => import('./components/ScanConfirmSheet'));
const ReceiveConfirmSheet = lazy(() => import('./components/ReceiveConfirmSheet'));
const DrugLookupSheet = lazy(() => import('./components/DrugLookupSheet'));

const TITLES: Record<Screen, [string, string]> = {
  login: ['', ''],
  home: ['ห้องยา OPD/IPD', ''],
  transfer: ['เติมหน้างาน', 'substock → ชั้นจ่ายยา'],
  refillsheet: ['ลงตามใบ', 'ใบเติมหน้างานในแอป'],
  reqcount: ['ใบตรวจนับ', 'นับก่อนออกใบขอเบิก'],
  tconfirm: ['ตรวจสอบก่อนยืนยัน', 'FEFO'],
  done: ['สำเร็จ', 'บันทึกในประวัติแล้ว'],
  receive: ['รับยาเข้า substock', 'ใบเบิกจากคลังยาใหญ่'],
  adjust: ['ยาเสีย / ยาหมดอายุ', 'ทุกรายการต้องระบุเหตุผล'],
  returns: ['คืนยา', 'ผู้ป่วยคืน · ระบุ HN และเหตุผล'],
  report: ['รายงาน', 'สำหรับ PTC / CQI'],
  labels: ['ระบบฉลาก QR', 'ตัวยา · lot · ชั้นวาง'],
  settings: ['ตั้งค่า', 'par level และเกณฑ์แจ้งเตือน'],
  more: ['เพิ่มเติม', ''],
  count: ['นับสต็อก', 'หน้างาน และ substock · ใช้เมื่อสงสัยยอดคลาดเคลื่อน'],
  reconcile: ['นำเข้าจาก HOSxP', 'ตัดยอดตามที่จ่ายจริง'],
  admin: ['จัดการผู้ใช้งาน', 'Audit log ทั้งระบบ'],
  meds: ['จัดการรายการยา', 'เพิ่ม / ปิดใช้งาน / ลบ'],
  substockcard: ['บัตรคุมยา', 'รับ-จ่าย-คงเหลือ real-time'],
};

// Screens that already put .work-screen / .home-screen on their own root.
const OWN_STYLE: Screen[] = ['home', 'transfer', 'reconcile'];
// Few-card screens where frosted glass is cheap.
const GLASS_SCREENS: Screen[] = ['more', 'adjust', 'returns', 'settings', 'admin', 'labels', 'tconfirm', 'done'];

const CAN_BACK: Screen[] = ['refillsheet', 'reqcount', 'tconfirm', 'adjust', 'returns', 'report', 'labels', 'settings', 'count', 'reconcile', 'admin', 'meds', 'substockcard'];
// Tab icons come from the app's own drawing set (components/Glyph.tsx), not from Unicode symbols (mismatched strokes on a real phone) nor
// emoji (every device draws its own, in its own colours, ignoring the active/inactive state and dark mode).
const NAV_DEF: [Screen, string, string][] = [
  ['home', TAB.home, 'home'],
  ['transfer', TAB.transfer, 'refill'],
  ['reconcile', TAB.reconcile, 'import'],
  ['receive', TAB.receive, 'box'],
  ['more', TAB.more, 'apps'],
];

/** The tab a screen belongs to. A screen opened from inside a tab used to match none of them: nothing in the bar was lit, and the sliding
 *  highlight was parked one slot off the left edge, showing as a stray sliver on every sub-screen. */
export function navTabOf(screen: Screen, doneKind: 'transfer' | 'receive' | 'recvPending' | null): Screen {
  if (NAV_DEF.some(([s]) => s === screen)) return screen;
  if (screen === 'tconfirm' || screen === 'refillsheet') return 'transfer';
  if (screen === 'reqcount') return 'receive';
  if (screen === 'done') return doneKind === 'transfer' ? 'transfer' : 'receive';
  return 'more';
}

export default function App() {
  const { state, myProfile, roleLabel, userName, go, theme, toggleTheme, openScanSearch, setReportTab } = useApp();
  const wide = useWide();

  // Direction-aware screen transition — every screen already fades itself in on mount, but
  // that read identical whether you'd just drilled into a screen or backed out of one. Nav
  // depth (state.navStack.length) only ever changes together with state.screen (see go()/
  // back() in AppContext.tsx), so comparing it to what it was last render — synchronously,
  // not in an effect, so the very first paint of the new screen already has the right
  // direction — is enough to tell "forward" (slide in from the right, like pushing a new
  // screen on) from "back" (slide in from the left, like popping one off) without any extra
  // state or a more invasive shared-element transition system.
  const prevDepthRef = useRef(state.navStack.length);
  const navDir = state.navStack.length >= prevDepthRef.current ? 'fwd' : 'back';
  prevDepthRef.current = state.navStack.length;

  // Real-world request: "สามารถกดถอยย้อนกลับได้แบบสะดวก ถอยกลับไปยังหน้าเดิมจุดเดิมได้อย่าง
  // รวดเร็ว" — every screen switch swaps the whole `<div key={state.screen}>` subtree inside
  // this one never-unmounted `<main>`, so nothing ever told the browser to keep/restore a
  // scroll position per screen. Bug this caused: `<main>`'s scrollTop is a raw pixel value that
  // survives the swap untouched by React — landing back on TRANSFER after having been 800px
  // down a long list, by way of an intermediate screen shorter than 800px (e.g. บัตรสต็อก for a
  // med with little history), silently clamps that value down to whatever that shorter screen's
  // max scrollTop was. The person taps back expecting the exact shelf-list spot they left, and
  // lands somewhere else on the same list instead — a real "same page, wrong point" bug, not
  // just "always starts at the top" (which would at least be predictable). Recording each
  // screen's scrollTop on the way out and restoring it on the way back in fixes both: a screen
  // shorter than where you left it no longer corrupts the saved value, and one that's at least
  // as tall lands you back exactly where you were.
  const mainRef = useRef<HTMLElement>(null);
  const scrollPositions = useRef<Partial<Record<Screen, number>>>({});
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (el) el.scrollTop = scrollPositions.current[state.screen] ?? 0;
  }, [state.screen]);
  // Header folds the big "Krongpinang Hospital" line away once the page is scrolled (it is ~40px of every screen that says
  // nothing new after the first glance) and brings it back at the top. Hysteresis (fold past 48px, unfold under 8px) so a page
  // that only just overflows can't flicker as the header's own height change shifts how far it can scroll.
  const [headerCompact, setHeaderCompact] = useState(false);
  const syncHeader = (top: number) => setHeaderCompact((c) => (c ? top > 8 : top > 48));
  const saveScroll = () => {
    const el = mainRef.current;
    if (el) { scrollPositions.current[state.screen] = el.scrollTop; syncHeader(el.scrollTop); }
  };
  useEffect(() => {
    // a screen switch restores its own scroll position (or 0) — re-read it once that has happened
    const r = requestAnimationFrame(() => { const el = mainRef.current; if (el) setHeaderCompact(el.scrollTop > 48); });
    return () => cancelAnimationFrame(r);
  }, [state.screen]);

  // Bug fix (accessibility): document.title never changed on navigation — every screen switch
  // in this SPA left the browser tab/history entry, and more importantly a screen reader's
  // "page loaded" announcement, stuck on the app's install-time name. A screen reader user
  // tapping a nav tab or drilling into a screen got zero confirmation anything happened unless
  // they read the header text themselves. Mirrors the same home ward-filter override the visible
  // header title gets below, since "ห้องยา OPD/IPD" is the more useful screen-reader title there.
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady) return;
    const [titleDef] = TITLES[state.screen];
    const screenTitle = state.screen === 'home'
      ? (state.wardFilter === 'opd' ? 'ห้องยา OPD' : state.wardFilter === 'ipd' ? 'ห้องยา IPD' : titleDef)
      : titleDef;
    document.title = screenTitle ? `${screenTitle} · KPNHOS-DRUG` : 'KPNHOS-DRUG SUBSTOCK-OPD-IPD-MANAGEMENT';
  }, [state.authStatus, state.dbReady, state.screen, state.wardFilter]);

  // After sign-in, a parked returns-report link takes the person straight to ↩️ รายงานคืนยา (ReportScreen reads the month/view).
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || !hasReturnsDeepLink()) return;
    setReportTab('returns');
    go('report');
  }, [state.authStatus, state.dbReady, go, setReportTab]);

  // Same for the executive dashboard link (📊 แดชบอร์ดคืนยา).
  useEffect(() => {
    if (state.authStatus !== 'signedIn' || !state.dbReady || !hasDashDeepLink()) return;
    setReportTab('rdash');
    go('report');
  }, [state.authStatus, state.dbReady, go, setReportTab]);

  // ค้นหาทั้งแอป (wide screens only): Ctrl/⌘+K opens or closes it, unless a dialog, sheet or the scanner is already asking for something.
  const [palette, setPalette] = useState(false);
  const canSearch = wide && state.authStatus === 'signedIn' && state.dbReady;
  useEffect(() => {
    if (!canSearch) { setPalette(false); return; }
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyK') return; // `code`, so it also works with the Thai keyboard layout on
      e.preventDefault(); // the browser's own Ctrl+K jumps to the address bar
      setPalette((o) => !o && !document.querySelector('[aria-modal="true"]'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canSearch]);

  if (state.authStatus !== 'signedIn') {
    return <LoginScreen />;
  }

  // An admin just reset this account's password — nothing else is usable until they pick their own.
  if (myProfile?.mustChangePassword) {
    return <ForcePasswordScreen />;
  }

  if (!state.dbReady || !state.lotsReady) {
    return (
      <div className="app-shell" style={{ overflowY: 'auto' }}>
        <SkeletonHome />
      </div>
    );
  }

  const [titleDef, sub] = TITLES[state.screen];
  // Home's own ward filter tabs change which ward's numbers the dashboard is showing —
  // the header title should say so too, not sit fixed on a title that used to hardcode "OPD"
  // regardless of what was actually on screen (a real bug once the app grew IPD support).
  const title = state.screen === 'home'
    ? (state.wardFilter === 'opd' ? 'ห้องยา OPD' : state.wardFilter === 'ipd' ? 'ห้องยา IPD' : titleDef)
    : titleDef;
  const headerSub = state.screen === 'home' ? 'รพ.กรงปินัง · ' + roleLabel() : state.screen === 'more' ? roleLabel() : sub;
  const canBack = CAN_BACK.includes(state.screen);
  const navTab = navTabOf(state.screen, state.doneKind);

  // A pending receive is real, actionable work sitting on someone's desk, so "รับเข้า" carries a live count from the same subscription the receive
  // screen uses. Same for a pending user account, which sits two taps deep behind "เพิ่มเติม"; state.users is only ever subscribed for an admin.
  const pendingUsers = state.users.filter((u) => !u.active).length;
  const menuGroups = moreMenuGroups(state.role, pendingUsers);
  const palettePages: PalettePage[] = [
    ...NAV_DEF.filter(([s]) => s !== 'more').map(([s, label, icon]) => ({ screen: s, label, icon })),
    { screen: 'returns', label: MENU.returns, icon: '↩️' },
    ...menuGroups.flatMap((g) => g.items.map((i) => ({ screen: i.screen, label: i.label, icon: i.icon, words: i.sub }))),
    { screen: 'more', label: TAB.more, icon: 'apps' },
  ];
  const badgeOf = (s: Screen) => (s === 'receive' && state.role !== 'tech' ? state.pending : s === 'more' ? pendingUsers : 0);

  return (
    <div className={'app-shell' + (wide ? ' app-shell--rail' : '')}>
      {wide && (
        <SideRail
          screen={state.screen} tab={navTab} onGo={go} userName={userName()} roleLabel={roleLabel()}
          tabs={NAV_DEF.map(([s, label, icon]) => ({ screen: s, label, icon, badge: badgeOf(s) }))}
          groups={menuGroups} onSearch={() => setPalette(true)}
        />
      )}
      <header className={'app-header' + (headerCompact ? ' app-header--compact' : '')} data-compact={headerCompact ? '1' : '0'} style={{ background: 'var(--hd-bg)', color: 'var(--hd-ink)', padding: 'calc(env(safe-area-inset-top, 0px) + 12px) var(--header-pad-x) 13px', flex: 'none', boxShadow: '0 4px 14px -6px rgba(0,76,75,.5)', position: 'relative', overflow: 'hidden', zIndex: 3 }}>
        <LoginArt calm />
        <div className="mesh-bg" aria-hidden="true" />
        {canBack ? (
          // Goes through the real browser history (see AppContext.tsx's popstate handler) rather
          // than calling back() directly, so this button and the physical/hardware back button
          // stay on the exact same stack instead of two that can drift out of sync.
          // Bug fix (usability, real-device mobile UX audit): 32px was under this app's own
          // ~44px tap-target convention (see ReceiveScreen's CardPeekButton) — this is the back
          // button, present on every sub-screen, so an undersized hit area here is a mis-tap
          // risk on every single "go back" tap in the app.
          <button onClick={() => history.back()} className="hd-btn hd-btn--back" aria-label="ย้อนกลับ" title="ย้อนกลับ" style={{ gridArea: 'lead' }}><Glyph e="back" size={22} /></button>
        ) : (
          // Real hospital crest, not just a screen title — every screen carries one now
          // (Login/SubstockCard/print sheets already did), but only shown here on the 5
          // bottom-nav root screens: a sub-screen already saw it on the way in, and this slot
          // is the back button's the moment there's somewhere to go back to. Sized to match the
          // back button above (44px) so the header doesn't jump in height depending on which of
          // the two this slot is showing.
          <div aria-hidden="true" className="hd-logo" style={{ gridArea: 'lead', position: 'relative', width: 44, height: 44, flex: 'none', filter: 'drop-shadow(0 3px 8px rgba(0,40,40,.45))' }}><AppIcon size={44} /></div>
        )}
        <div className="app-header-brand" style={{ gridArea: 'brand', position: 'relative', minWidth: 0 }}>
          {/* App name — always visible so nobody has to guess which app they are in. Decorative
              duplicate of the document title; the screen title below stays the accessible heading. */}
          <div className="brand-mark" aria-hidden="true" data-testid="brand-mark">
            <span className="brand-mark-name">Krongpinang Hospital</span>
            <span className="brand-mark-tag">DRUG · SUBSTOCK</span>
          </div>
        </div>
        <div key={state.screen + '|' + title} style={{ gridArea: 'title', position: 'relative', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', animation: 'fade .22s var(--ease-out)' }}>
          <h1 className="app-header-title" style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.2, marginInline: 0, letterSpacing: 0, fontFamily: 'inherit' }}>{title}</h1>
          <div className="clip1" style={{ fontSize: 12.5, opacity: 0.82 }}>{headerSub}</div>
        </div>
        {/* Real request: "ค้นหายาแบบสแกนบาร์โค้ด/QR ได้ทุกหน้าจอ" — scan-to-find-a-drug used to
            live only as one icon button on จัดการรายการยา (MedsScreen), even though the
            underlying capability (openScanSearch('viewMed') → AppContext.tsx's qrDecoded,
            'viewMed' branch) was already fully general: scan any med/lot QR anywhere, jump
            straight to that drug's record. Promoted into the header itself (QrModal is already
            mounted globally, see below) so it's one tap from every single screen, not just one. */}
        {/* Bug fix (usability, real-device mobile UX audit): 32px was under this app's own
            ~44px tap-target convention — this button sits in the header of every screen. */}
        <div className="app-header-actions" style={{ gridArea: 'actions', position: 'relative' }}>
        <button
          onClick={() => openScanSearch('viewMed')}
          className="hd-btn"
          title="สแกน QR ค้นหายา"
          aria-label="สแกน QR ค้นหายา"
        >
          <Glyph e="scan" size={22} />
          </button>
          <button
          onClick={(e) => revealTheme(e.currentTarget, toggleTheme)}
          className="hd-btn hd-btn--theme"
          title={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
          aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
        >
          <span key={theme} className="hd-theme-ico"><Glyph e={theme === 'dark' ? 'moon' : 'sun'} size={22} /></span>
          </button>
          <div
            title={
              state.online && state.syncing ? 'กำลังส่งข้อมูลที่ค้างไว้ตอนออฟไลน์ขึ้น Firestore'
              : state.online ? 'เชื่อมต่ออินเทอร์เน็ตอยู่'
              : 'ออฟไลน์ — ดูข้อมูลได้ แต่ยังบันทึกไม่ได้'
            }
            style={{ position: 'relative', border: 0, background: !state.online ? 'var(--amber-bg)' : state.syncing ? 'var(--green-tint)' : 'rgba(255,255,255,.14)', color: !state.online ? 'var(--amber-ink)' : state.syncing ? 'var(--green)' : 'var(--hd-ink)', padding: '6px 9px', borderRadius: 8, fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}
          >
            <span style={{ position: 'relative', width: 6, height: 6, borderRadius: '50%', background: !state.online ? 'var(--amber)' : state.syncing ? 'var(--green)' : '#5adc8c', display: 'inline-block', flex: 'none' }} className={state.online ? 'status-dot status-dot--live' : 'status-dot'} />
            {/* Bug fix: confirmed live at a 320px viewport (the smallest phones this PWA still
                needs to support) — four fixed-width header controls (back/crest, scan, theme,
                this pill) left so little room for the title that it truncated to "จัดการ…"/
                "รายงาน" losing the actual screen name. This label was the single widest of the
                fixed elements and the least essential (the dot's color + this element's own
                `title` tooltip already carry the same information) — hide it below 340px and
                give that space back to the title instead. */}
            <span className="status-label">{!state.online ? 'ออฟไลน์' : state.syncing ? 'กำลังซิงค์…' : 'ออนไลน์'}</span>
          </div>
        </div>
      </header>
      <SyncPaused paused={state.dataSyncPaused && state.online} />

      {state.screen !== 'home' && <ReconcileReminder />}
      <ContextBar screen={state.screen} adjType={state.adjType} doneKind={state.doneKind} />

      {!state.online && (
        <div style={{ flex: 'none', background: 'var(--amber-bg)', borderBottom: '1px solid var(--amber-border)', color: 'var(--amber-ink)', padding: '8px 16px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, animation: 'fade .22s var(--ease-out)' }}>
          <span style={{ animation: 'pulse 1.6s infinite' }}>◍</span>
          <span><b>ออฟไลน์ — ยังบันทึกยอดไม่ได้</b> ดูข้อมูลล่าสุดได้ ที่กรอกค้างไว้ไม่หาย กลับมาออนไลน์แล้วค่อยกดบันทึก</span>
        </div>
      )}

      {/* Bug fix: coming back online used to flip silently straight back to a plain "ออนไลน์"
          with no signal that anything saved while offline was still in flight — someone closing
          the app in that window had no way to know whether it was actually safe to. Shown only
          during the real flush (state.syncing, cleared once waitForPendingWrites() resolves —
          see AppContext.tsx), not a fixed timer, so it never lies about being done early. */}
      {state.online && state.syncing && (
        <div style={{ flex: 'none', background: 'var(--green-tint)', borderBottom: '1px solid var(--border-soft)', color: 'var(--green)', padding: '8px 16px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8, animation: 'fade .22s var(--ease-out)' }}>
          <span style={{ animation: 'pulse 1.6s infinite' }}>◍</span>
          <span>กำลังส่งข้อมูลที่ค้างไว้ตอนออฟไลน์ขึ้นระบบ…</span>
        </div>
      )}

      <main ref={mainRef} onScroll={saveScroll} style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {/* "login look" on every working screen (rounds 1–3): a soft aurora wash behind the page (.work-screen) and, on the few-card
            screens only, frosted-glass cards (.work-screen--glass). home/transfer/reconcile carry their own wrapper class already.
            The big list screens (count, receive, meds, report…) stay opaque: backdrop-filter on dozens of rows is what slows old tablets. */}
        <div key={state.screen} className={(navDir === 'fwd' ? 'nav-slide-fwd' : 'nav-slide-back') + (OWN_STYLE.includes(state.screen) ? '' : ' work-screen') + (GLASS_SCREENS.includes(state.screen) ? ' work-screen--glass' : '')}>
          <ScreenErrorBoundary screen={state.screen} onHome={() => go('home')}>
            <Suspense fallback={<ScreenLoading />}>
              <Screens screen={state.screen} />
            </Suspense>
          </ScreenErrorBoundary>
        </div>
      </main>

      {!wide && <nav className="nav-float" style={{ flex: 'none', display: 'flex', background: 'var(--glass-bg)', backdropFilter: 'blur(18px) saturate(1.6)', WebkitBackdropFilter: 'blur(18px) saturate(1.6)', border: '1px solid var(--border)', position: 'relative', zIndex: 3 }}>
        <span
          className="nav-pill"
          aria-hidden="true"
          style={{ left: `calc(${NAV_DEF.findIndex(([s]) => s === navTab) * 100 / NAV_DEF.length}% + 3px)`, width: `calc(${100 / NAV_DEF.length}% - 6px)` }}
        />
        {NAV_DEF.map(([s, label, icon]) => {
          const active = navTab === s;
          const badge = badgeOf(s);
          return (
            <button
              key={s}
              onClick={() => go(s)}
              className="nav-tab"
              data-on={active ? '1' : '0'}
              aria-current={active ? (state.screen === s ? 'page' : 'true') : undefined}
            >
              <span className="nav-tab-ico">
                <Glyph e={icon} size={24} />
                {badge > 0 && (
                  <span key={badge} style={{ position: 'absolute', top: -7, right: -14, minWidth: 18, height: 18, padding: '0 4px', borderRadius: 9, background: 'var(--amber)', color: 'var(--bg-card)', fontSize: 11, fontWeight: 800, lineHeight: '18px', textAlign: 'center', boxShadow: '0 0 0 2px var(--bg-card)', animation: 'pop .35s var(--ease-spring) both' }}>{badge}</span>
                )}
              </span>
              <span className="nav-tab-label">{label}</span>
            </button>
          );
        })}
      </nav>}

      <Suspense fallback={null}>
        <QrModal />
        <ScanConfirmSheet />
        <ReceiveConfirmSheet />
        <DrugLookupSheet />
      </Suspense>
      <CommandPalette open={wide && palette} onClose={() => setPalette(false)} pages={palettePages} />
      <DropAnywhere />
      <NetWait />
      <ConfirmDialog />
      <PromptDialog />
      <IdleLogoutWarning />
      <UpdateBanner />
      <Toast />
    </div>
  );
}

function ScreenLoading() {
  return (
    <div style={{ animation: 'fade .15s' }}>
      <SkeletonScreen />
    </div>
  );
}

function Screens({ screen }: { screen: Screen }) {
  switch (screen) {
    case 'home': return <HomeScreen />;
    case 'transfer': return <TransferScreen />;
    case 'refillsheet': return <RefillSheetScreen />;
    case 'reqcount': return <ReqCountScreen />;
    case 'tconfirm': return <TConfirmScreen />;
    case 'done': return <DoneScreen />;
    case 'receive': return <ReceiveScreen />;
    case 'adjust': return <AdjustScreen only="loss" />;
    case 'returns': return <AdjustScreen only="return" />;
    case 'report': return <ReportScreen />;
    case 'labels': return <LabelsScreen />;
    case 'settings': return <SettingsScreen />;
    case 'count': return <CountScreen />;
    case 'reconcile': return <ReconcileScreen />;
    case 'admin': return <AdminScreen />;
    case 'meds': return <MedsScreen />;
    case 'substockcard': return <SubstockCardScreen />;
    case 'more': return <MoreScreen />;
    default: return null;
  }
}
