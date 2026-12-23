// The main menu on wide screens (≥1024px): the tabs plus every screen of "เพิ่มเติม", one click each. On a computer the bottom tab bar stretched
// across the whole window and everything under "เพิ่มเติม" was two clicks away. Phones and upright tablets keep the bottom bar (App.tsx).
import AppIcon from './AppIcon';
import { Glyph } from './Glyph';
import { MENU, MENU_SHORT, TAB } from '../navLabels';
import type { MenuGroup } from '../moreMenu';
import type { Screen } from '../types';

export function SideRail({ screen, tab, tabs, groups, onGo, onSearch, userName, roleLabel }: {
  screen: Screen; tab: Screen; tabs: { screen: Screen; label: string; icon: string; badge: number }[]; groups: MenuGroup[];
  onGo: (s: Screen) => void; onSearch: () => void; userName: string; roleLabel: string;
}) {
  const item = (s: Screen, label: string, icon: string, on: boolean, badge = 0) => (
    <button key={s} type="button" className="rail-item" data-on={on ? '1' : '0'} aria-current={on ? 'page' : undefined} onClick={() => onGo(s)}>
      <Glyph e={icon} size={21} />
      <span className="rail-label">{label}</span>
      {badge > 0 && <span className="rail-badge">{badge}</span>}
    </button>
  );
  const listed = new Set<Screen>(['returns', ...groups.flatMap((g) => g.items.map((i) => i.screen))]);
  const active = listed.has(screen) ? screen : tab; // ตรวจสอบ / สำเร็จ have no entry of their own: their tab stays lit
  return (
    <nav className="side-rail" aria-label="เมนูหลัก">
      <div className="rail-brand" aria-hidden="true">
        <AppIcon size={42} />
        <span><b>DRUG SUBSTOCK</b><small>OPD · IPD</small></span>
      </div>
      <button type="button" className="rail-search" onClick={onSearch} aria-label="ค้นหาทั้งแอป (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K">
        <Glyph e="search" size={18} /><span>ค้นหายา หรือหน้า</span><kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      <div className="rail-scroll">
        {tabs.filter((t) => t.screen !== 'more').map((t) => item(t.screen, t.label, t.icon, active === t.screen, t.badge))}
        {groups.map((g, i) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <div className="rail-title" aria-hidden="true">{g.title}</div>
            {i === 0 && item('returns', MENU.returns, '↩️', active === 'returns')}
            {g.items.map((m) => item(m.screen, MENU_SHORT[m.screen] ?? m.label, m.icon, active === m.screen, m.badge ?? 0))}
          </div>
        ))}
      </div>
      <button type="button" className="rail-me" data-on={active === 'more' ? '1' : '0'} aria-current={active === 'more' ? 'page' : undefined} onClick={() => onGo('more')}>
        <Glyph e="👤" size={22} />
        <span><b>{userName}</b><small>{roleLabel} · {TAB.more}</small></span>
      </button>
    </nav>
  );
}
