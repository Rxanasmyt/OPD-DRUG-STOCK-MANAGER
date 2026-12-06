// Legibility floor: on-screen text (inline `fontSize:` in screens/components) must be ≥ 11px. Thai script at 8–10px is hard to read on a phone for a
// pharmacist at the counter. Deliberate exceptions: the scaled label-print preview (LabelsScreen), the tab-bar badge (App.tsx) and SVG chart axes (UsageCharts).
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const EXEMPT = new Set(['src/screens/LabelsScreen.tsx', 'src/App.tsx', 'src/screens/UsageCharts.tsx']);
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

describe('minimum on-screen font size', () => {
  const files = walk('src').filter((p) => p.endsWith('.tsx') && !p.includes('.test.') && !EXEMPT.has(p.replace(/\\/g, '/')));
  it('no inline fontSize below 11px', () => {
    const bad: string[] = [];
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => { for (const m of l.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)\b/g)) if (parseFloat(m[1]!) < 11) bad.push(f + ':' + (i + 1) + ' fontSize ' + m[1]); });
    }
    expect(bad).toEqual([]);
  });
  // The first check only sees a literal `fontSize: 10`. Sizes also arrive through component props/defaults, ternaries and arithmetic
  // (Badge size = 10, WardBadge `small ? 9.5 : 10.5`, Qty unit `size - 1.5`) — those rendered 9–10.5px text on the live app.
  it('no sub-11px size via size props/defaults, ternaries or Math.max floors', () => {
    const bad: string[] = [];
    const sub = '(?:[0-9]|10)(?:\\.[0-9]+)?';
    const patterns = [
      new RegExp('\\bsize\\s*=\\s*\\{?\\s*(' + sub + ')\\s*\\}?[,\\s/>]', 'g'),            // Badge size = 10 / size={10.5}
      new RegExp('fontSize:\\s*[^,}]*\\?\\s*(' + sub + ')\\s*:', 'g'),                      // fontSize: small ? 9.5 : 10.5
      new RegExp('fontSize:\\s*[^,}]*:\\s*(' + sub + ')\\b', 'g'),
      new RegExp('fontSize:\\s*Math\\.max\\(\\s*(' + sub + ')\\s*,', 'g'),                    // Math.max(10, …)
    ];
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (f.endsWith('MedDot.tsx') || /<MedDot\b|aria-hidden/.test(l) || /<(circle|text|rect)\b/.test(l)) return; // dots and aria-hidden glyphs are shapes, SVG chart text is scaled
        for (const re of patterns) for (const m of l.matchAll(re)) if (parseFloat(m[1]!) < 11) bad.push(f + ':' + (i + 1) + ' ' + m[0].trim());
      });
    }
    expect(bad).toEqual([]);
  });
});
