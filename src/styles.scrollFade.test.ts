// The left fade of .scroll-fade-x must not sit on top of the first item at rest (live-app bug: "เรียง:" and the first chip were half-faded).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('.scroll-fade-x', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  const rule = /\.scroll-fade-x\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  it('reserves as much left padding as the fade is wide, cancelled by a negative margin', () => {
    const fade = Number(/transparent 0, black (\d+)px/.exec(rule)?.[1]);
    expect(fade).toBeGreaterThan(0);
    expect(Number(/padding-left:\s*(\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(fade);
    expect(Number(/margin-left:\s*-(\d+)px/.exec(rule)?.[1])).toBe(Number(/padding-left:\s*(\d+)px/.exec(rule)?.[1]));
  });
});
