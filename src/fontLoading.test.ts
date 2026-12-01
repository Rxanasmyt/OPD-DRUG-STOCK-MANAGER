// Font-loading regression: the Google Fonts stylesheet must not block first paint, and the service worker must cache the font files.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('web-font loading', () => {
  const html = readFileSync('index.html', 'utf8');
  it('loads the Google Fonts stylesheet without blocking render (media=print swap) with a noscript fallback', () => {
    const link = html.split('\n').find((l) => l.includes('fonts.googleapis.com/css2') && l.includes('<link') && !l.includes('<noscript'))!;
    expect(link).toContain('media="print"');
    expect(link).toContain("onload=\"this.media='all'\"");
    expect(html).toMatch(/<noscript><link[^>]*fonts\.googleapis\.com\/css2/);
  });
  it('keeps display=swap so text is never invisible while a font loads', () => {
    expect(html).toContain('display=swap');
  });
  it('service worker caches the font stylesheet and files (offline / cleared-cache cold start)', () => {
    const cfg = readFileSync('vite.config.ts', 'utf8');
    expect(cfg).toContain('fonts\\.googleapis\\.com');
    expect(cfg).toContain('fonts\\.gstatic\\.com');
    expect(cfg).toContain("handler: 'CacheFirst'");
  });
});
