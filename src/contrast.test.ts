// WCAG 2.2 · 1.4.3 contrast (AA, 4.5:1 for normal text): guards the light-theme text colours that were below it (muted on tinted surfaces 4.45,
// amber text 3.88 on white, input placeholder 2.65).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles.css', 'utf8');
const rootBlock = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
const v = (name: string): string => {
  const m = new RegExp('--' + name + ':\\s*#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\\b').exec(rootBlock);
  if (!m) throw new Error('missing --' + name);
  const h = m[1]!;
  return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h);
};
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };

describe('light-theme text contrast ≥ 4.5:1', () => {
  const surfaces = ['bg-card', 'bg-app', 'bg-subtle'];
  for (const text of ['muted', 'amber', 'green', 'red']) {
    for (const s of surfaces) {
      it('--' + text + ' on --' + s, () => expect(ratio(v(text), v(s))).toBeGreaterThanOrEqual(4.5));
    }
  }
  it('input placeholder on a white field', () => {
    const m = /input::placeholder[^{]*\{\s*color:\s*(#[0-9a-fA-F]{6})/.exec(css)!;
    expect(ratio(m[1]!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});
