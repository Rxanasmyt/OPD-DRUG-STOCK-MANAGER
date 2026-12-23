import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Live finding (3.381.1): Thai tone marks above upper vowels and vowels below the baseline stick out of the line box, so a box written as
 * `overflow: hidden; text-overflow: ellipsis` cut them off: the header read "เพิมเติม" and the count screen "ชันจ่ายยา". One-line texts must use the .clip1
 * class (padding above/below, taken back by a negative margin). jsdom cannot measure glyphs, so what is guarded is that nobody writes the bare pattern again. */
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
});
const css = readFileSync('src/styles.css', 'utf8');

describe('Thai marks are not cut off', () => {
  it('no component writes a bare inline ellipsis (use className="clip1")', () => {
    const bare = files('src').flatMap((p) => readFileSync(p, 'utf8').split('\n')
      .filter((l) => l.includes("textOverflow: 'ellipsis'") && !/clip1|clip-pad/.test(l) && !/padding: /.test(l) && !/<Td /.test(l))
      .map((l) => p + ': ' + l.trim().slice(0, 90)));
    expect(bare).toEqual([]);
  });

  it('.clip1 and the header title keep room above and below the line', () => {
    const rule = css.split('\n').find((l) => l.startsWith('.clip1, ') && l.includes('padding-block'))!;
    expect(rule).toContain('.app-header-title');
    expect(rule).toContain('.loc-switch__text small');
    expect(rule).toMatch(/padding-block: \.34em; margin-block: -\.34em;/);
  });

  it('every ellipsis rule in styles.css that can hold Thai text is on that list', () => {
    const list = css.split('\n').find((l) => l.startsWith('.clip1, ') && l.includes('padding-block'))!;
    const own = ['.clip1', '.hold-chip', '.brand-mark-name', '.brand-mark-tag']; // hold-chip has its own padding; the brand marks are Latin
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*text-overflow: ellipsis[^{}]*)\}/g)].map((m) => m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').trim());
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.filter((r) => !own.includes(r) && !list.includes(r))).toEqual([]);
  });
});
