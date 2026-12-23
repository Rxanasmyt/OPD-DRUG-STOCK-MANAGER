// The bottom tabs' icons. History: mismatched Unicode symbols (▤ ⇄ ⇩ ⬓ ≡) → emoji → the app's own drawing set (components/Glyph.tsx), because every
// device draws emoji differently and they cannot follow the active state or the dark theme. Locks in: one drawing per tab, the SAME drawing
// wherever the same action appears, and a tab that is lit on every screen (a sub-screen used to light none and leave a sliver of the
// highlight showing at the left edge).
import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import App, { navTabOf } from './App';
import { renderWithApp } from './test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from './test-utils/firebaseTestDouble';
import { SCREEN_MANUAL } from './navLabels';
import type { Screen } from './types';

const MED = {
  id: 'm1', code: 'MED-0001', name: 'Amoxicillin 500mg', unit: 'เม็ด', dosageForm: 'เม็ด',
  price: 1, had: false, active: true, parSub: 500, parFloor: 100, floor: 10, bin: 'A1',
  used30: 0, usedPrev30: 0, volatility: 0,
};

async function openApp() {
  renderWithApp(<App />);
  await signInAs('u1', { role: 'pharm', name: 'ทดสอบ ภก.', username: 'test' });
  await waitFor(() => expect(hasListener('meds')).toBe(true));
  // At least one active med, so HomeScreen renders its normal dashboard (with the two quick-action buttons this test checks).
  fireCollection('meds', [MED]);
  fireCollection('lots', []);
  return screen.findByRole('navigation');
}

describe('App — bottom tabs', () => {
  it('draws one icon of the shared set per tab, no emoji or Unicode symbol', async () => {
    const nav = await openApp();
    expect([...nav.querySelectorAll('svg[data-glyph]')].map((s) => s.getAttribute('data-glyph'))).toEqual(['home', 'refill', 'import', 'box', 'apps']);
    expect(nav.textContent).not.toMatch(/[▤⇄⇩⬓≡]|\p{Extended_Pictographic}/u);
    // HomeScreen's shortcuts (คืนยา · นับสต็อก · บัตรคุมยา · รายงาน) carry the same drawings as the menu entries they lead to.
    const main = document.querySelector('main') as HTMLElement;
    const drawn = [...main.querySelectorAll('svg[data-glyph]')].map((s) => s.getAttribute('data-glyph'));
    expect(drawn).toEqual(expect.arrayContaining(['giveback', 'count', 'card', 'chart']));
  });

  it('keeps "เพิ่มเติม" lit on a screen opened from it, with the highlight inside the bar', async () => {
    const nav = await openApp();
    const tab = (name: string) => within(nav).getByRole('button', { name: new RegExp(name) });
    expect(tab('หน้าหลัก')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(tab('เพิ่มเติม'));
    fireEvent.click(await screen.findByRole('button', { name: /บัตรคุมยา/ }));
    await screen.findByText(/ค้นหายาเพื่อเปิดบัตรคุมยา/);
    expect(tab('เพิ่มเติม')).toHaveAttribute('aria-current', 'true'); // inside the tab, not the tab's own page
    expect(tab('หน้าหลัก')).not.toHaveAttribute('aria-current');
    expect((nav.querySelector('.nav-pill') as HTMLElement).style.left).toBe('calc(80% + 3px)');
  });

  it('every screen belongs to one of the five tabs', () => {
    const tabs = ['home', 'transfer', 'reconcile', 'receive', 'more'];
    for (const s of Object.keys(SCREEN_MANUAL) as Screen[]) expect(tabs).toContain(navTabOf(s, null));
    expect(navTabOf('tconfirm', null)).toBe('transfer');
    expect(navTabOf('done', 'transfer')).toBe('transfer');
    expect(navTabOf('done', 'receive')).toBe('receive');
  });
});
