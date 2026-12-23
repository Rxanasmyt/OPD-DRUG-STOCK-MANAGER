// Wide screens (≥1024px) swap the bottom tab bar for a side menu that lists every screen; phones keep the bar exactly as it was.
import { afterEach, describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { renderWithApp } from './test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from './test-utils/firebaseTestDouble';
import { MENU, MENU_SHORT, TAB } from './navLabels';
import { WIDE_QUERY } from './utils/useWide';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1', used30: 0, usedPrev30: 0, volatility: 0,
};
const realMatchMedia = window.matchMedia;
afterEach(() => { window.matchMedia = realMatchMedia; });
function setWide(on: boolean) {
  window.matchMedia = ((q: string) => ({ matches: on && q === WIDE_QUERY, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
}
async function open(role: 'pharm' | 'admin') {
  renderWithApp(<App />);
  await signInAs('u1', { role, name: 'ภก.ทดสอบ', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  fireCollection('meds', [MED]);
  fireCollection('lots', []);
  return screen.findByRole('navigation');
}

describe('side menu on wide screens', () => {
  it('lists the tabs and every เพิ่มเติม screen, opens them in one click and marks where you are', async () => {
    setWide(true);
    const nav = await open('admin');
    expect(nav).toHaveClass('side-rail');
    for (const label of [TAB.home, TAB.transfer, TAB.reconcile, TAB.receive, MENU.returns, MENU.adjust, MENU_SHORT.count!, MENU.meds, MENU_SHORT.settings!, MENU_SHORT.report!, MENU.substockcard, MENU.labels, MENU_SHORT.admin!]) {
      expect(within(nav).getByRole('button', { name: label })).toBeInTheDocument();
    }
    fireEvent.click(within(nav).getByRole('button', { name: MENU.substockcard }));
    await screen.findByText(/ค้นหายาเพื่อเปิดบัตรคุมยา/);
    expect(within(nav).getByRole('button', { name: MENU.substockcard })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getAllByRole('button').filter((b) => b.getAttribute('aria-current'))).toHaveLength(1);
  });

  it('hides admin-only screens from a pharmacist', async () => {
    setWide(true);
    const nav = await open('pharm');
    expect(within(nav).queryByRole('button', { name: MENU.meds })).toBeNull();
    expect(within(nav).queryByRole('button', { name: MENU_SHORT.admin! })).toBeNull();
    expect(within(nav).getByRole('button', { name: MENU_SHORT.settings! })).toBeInTheDocument();
  });

  it('a phone keeps the five-tab bar', async () => {
    setWide(false);
    const nav = await open('admin');
    expect(nav).not.toHaveClass('side-rail');
    expect(within(nav).getAllByRole('button')).toHaveLength(5);
  });
});

describe('ค้นหาทั้งแอป (Ctrl+K)', () => {
  const press = (init: KeyboardEventInit) => fireEvent.keyDown(document.activeElement ?? document.body, { bubbles: true, ...init });
  const box = () => screen.queryByRole('dialog', { name: 'ค้นหาทั้งแอป' });

  it('opens with Ctrl+K whatever the keyboard layout, finds a drug and opens its overview with Enter', async () => {
    setWide(true);
    await open('pharm');
    press({ ctrlKey: true, key: 'า', code: 'KeyK' }); // Thai layout: the same key types another letter
    const input = within(box()!).getByRole('combobox');
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: 'amox' } });
    const hits = within(box()!).getAllByRole('option');
    expect(hits[0]).toHaveAttribute('aria-selected', 'true');
    expect(hits[0]!.textContent).toContain('Amoxicillin 500mg');
    expect(hits[0]!.textContent).toContain('หน้างาน 10');
    press({ key: 'Enter' });
    expect(box()).toBeNull();
    expect(await screen.findByRole('dialog', { name: /Amoxicillin/ })).toBeInTheDocument();
  });

  it('goes to a page with the arrows, lists only pages the role may open, and closes with Escape', async () => {
    setWide(true);
    const nav = await open('pharm');
    fireEvent.click(within(nav).getByRole('button', { name: /ค้นหาทั้งแอป/ }));
    const names = within(box()!).getAllByRole('option').map((o) => o.textContent);
    expect(names.some((n) => n!.includes(MENU.meds) || n!.includes(MENU.admin))).toBe(false);
    press({ key: 'Escape' });
    expect(box()).toBeNull();
    press({ metaKey: true, key: 'k', code: 'KeyK' });
    fireEvent.change(within(box()!).getByRole('combobox'), { target: { value: 'บัตรคุม' } });
    press({ key: 'ArrowDown' });
    press({ key: 'Enter' });
    await screen.findByText(/ค้นหายาเพื่อเปิดบัตรคุมยา/);
  });

  it('does nothing on a phone', async () => {
    setWide(false);
    await open('pharm');
    press({ ctrlKey: true, key: 'k', code: 'KeyK' });
    expect(box()).toBeNull();
  });
});
