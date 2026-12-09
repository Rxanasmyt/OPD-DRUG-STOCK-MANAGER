// "เมื่อกดบวกจะกดตรวจสอบ ต้องกดเลื่อนล่างสุด ซึ่งใช้งานยาก" — the เติมหน้างาน cart bar (ตรวจสอบ →) must stay on screen while the list scrolls.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('.tf-bar (เติมหน้างาน cart bar)', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  const rule = /\.tf-bar\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  it('is sticky to the bottom of the visible area, not absolutely placed at the end of the list', () => {
    expect(rule).toMatch(/position:\s*sticky/);
    expect(rule).toMatch(/bottom:\s*\d+px/);
    expect(readFileSync('src/screens/TransferScreen.tsx', 'utf8')).not.toMatch(/className="tf-bar"[^>]*position: 'absolute'/);
  });
});
