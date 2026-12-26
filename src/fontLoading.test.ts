// The app's fonts ship with it. They used to come from Google Fonts at run time: on a slow or filtered hospital network the first screen changed
// letter shapes half-way, and a fresh device that was offline never got the real Thai font at all.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { docHtml } from './utils/printDoc';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/fonts.css', 'utf8');
const faces = css.match(/@font-face \{[^}]*\}/g) ?? [];

describe('web fonts', () => {
  it('asks no third party for fonts', () => {
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(css).not.toMatch(/url\(['"]?https?:/);
    expect(readFileSync('src/main.tsx', 'utf8')).toContain("import './fonts.css'");
  });

  it('every face points at a file that exists, keeps text visible while loading, and says which letters it covers', () => {
    expect(faces.length).toBeGreaterThan(0);
    for (const f of faces) {
      const file = /url\('([^']+)'\)/.exec(f)?.[1] ?? '';
      expect(existsSync('node_modules/' + file), file).toBe(true);
      expect(f).toContain('font-display: swap');
      expect(f).toContain('unicode-range:');
    }
  });

  it('covers Thai and Latin at every weight the UI font is used in, and is precached for offline use', () => {
    for (const w of [400, 500, 600, 700]) for (const s of ['thai', 'latin']) expect(css).toContain(`bai-jamjuree-${s}-${w}-normal.woff2`);
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/globPatterns: \['[^']*woff2/);
  });
});

describe('the printed forms', () => {
  it('bring their own typeface with full addresses and ask no third party', () => {
    const page = docHtml({ title: 'ใบทดสอบ', body: '<table></table>' });
    expect(page).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    const own = page.match(/@font-face \{[^}]*\}/g) ?? [];
    expect(own).toHaveLength(10);
    for (const f of own) { expect(f).toMatch(/url\('(https?|file|data):/); expect(f).toContain('font-display: swap'); } // "block" would print blank letters when the file is late
  });
});

describe('installed app', () => {
  it('follows the device orientation, so a tablet on its side reaches the wide layout', () => {
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("orientation: 'any'");
  });
});
