// The header folds the "Krongpinang Hospital" brand line away while a page is scrolled and brings it back at the top,
// with hysteresis (fold past 48px, unfold under 8px) so it cannot flicker around one threshold.
import { describe, it, expect } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import App from './App';
import { renderWithApp } from './test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from './test-utils/firebaseTestDouble';

describe('App — header folds while scrolling', () => {
  it('folds past 48px, stays folded between 8 and 48, unfolds near the top', async () => {
    renderWithApp(<App />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 'test' });
    await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', []); fireCollection('lots', []);
    await screen.findByRole('navigation');
    const header = document.querySelector('header.app-header') as HTMLElement;
    const main = document.querySelector('main') as HTMLElement;
    expect(header).toHaveAttribute('data-compact', '0');
    fireEvent.scroll(main, { target: { scrollTop: 30 } });
    expect(header).toHaveAttribute('data-compact', '0');
    fireEvent.scroll(main, { target: { scrollTop: 120 } });
    expect(header).toHaveAttribute('data-compact', '1');
    fireEvent.scroll(main, { target: { scrollTop: 30 } });
    expect(header).toHaveAttribute('data-compact', '1');
    fireEvent.scroll(main, { target: { scrollTop: 0 } });
    expect(header).toHaveAttribute('data-compact', '0');
    expect(document.querySelector('[data-testid="brand-mark"]')).toBeInTheDocument(); // folded, never removed
  });
});
