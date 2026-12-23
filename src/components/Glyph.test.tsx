import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { DRAWINGS, EMOJI_GLYPH, Glyph, glyphFor, iconText } from './Glyph';

describe('Glyph', () => {
  it('finds a drawing with or without the emoji variation selector', () => {
    expect(glyphFor('🗑')).toBe('bin');
    expect(glyphFor('🗑️')).toBe('bin');
    expect(glyphFor('0️⃣')).toBe('zero');
    expect(glyphFor('scan')).toBe('scan');
    expect(glyphFor('constructor')).toBeNull();
  });

  it('shows an emoji it has no drawing for as text, never a blank', () => {
    const { container } = render(<Glyph e="🦠" />);
    expect(container.textContent).toBe('🦠');
    expect(container.querySelector('svg')).toBeNull();
  });

  it('every mapped emoji points at an existing drawing, and drawings are decorative', () => {
    for (const name of Object.values(EMOJI_GLYPH)) expect(DRAWINGS).toHaveProperty(name);
    const { container } = render(<Glyph e="📦" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('iconText keeps the words and draws the emoji', () => {
    const { container } = render(<p>{iconText('🔢 นับหน้างาน · 📦 นับ substock')}</p>);
    expect(container.textContent).toBe(' นับหน้างาน ·  นับ substock');
    expect([...container.querySelectorAll('svg')].map((s) => s.getAttribute('data-glyph'))).toEqual(['count', 'box']);
    expect(iconText('ไม่มีไอคอน')).toBe('ไม่มีไอคอน');
  });
});
