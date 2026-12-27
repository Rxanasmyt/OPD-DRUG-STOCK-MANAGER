// An animation that never ends may only move or fade: transform and opacity are done by the graphics chip. Anything else is redrawn by the processor 60 times
// a second for as long as the screen is open — endless stripes on the refill cards once kept a phone half busy all shift long.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const keyframes = new Map([...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => [m[1]!, m[2]!]));
/** grey placeholder boxes, on the screen for a moment while data loads */
const SHORT_LIVED = ['shimmer'];

describe('endless animations', () => {
  const endless = [...new Set([...css.matchAll(/animation:\s*([^;}]+)/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/)).filter((a) => /\binfinite\b/.test(a)).map((a) => a.trim().split(/\s+/).find((w) => keyframes.has(w)) ?? a.trim()))];
  it('are found', () => { expect(endless.length).toBeGreaterThan(5); expect(endless).toContain('statusPing'); });
  it.each(endless.filter((n) => !SHORT_LIVED.includes(n)))('%s only moves or fades', (name) => {
    const props = [...(keyframes.get(name) ?? 'unknown: x').matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    expect([...new Set(props)].filter((p) => p !== 'transform' && p !== 'opacity')).toEqual([]);
  });
});
