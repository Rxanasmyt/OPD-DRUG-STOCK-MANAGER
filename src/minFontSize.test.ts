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
});
