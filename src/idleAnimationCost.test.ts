// An always-on header animation costs main-thread time on EVERY screen of a tablet left open all shift (measured: ~45 ms/s idle from two
// infinite paint-bound animations vs ~9 ms/s after). Guard the two that were the cause so they are not reintroduced.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'styles.css'), 'utf8').replace(/\/\*[^]*?\*\//g, ''); // comments stripped
const app = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8');

describe('idle animation cost', () => {
  it('the header brand sheen (background-position on clipped text, paint-bound) is a finite flourish, not infinite', () => {
    // the header's own rule (inside @supports) — the login page's separate .login-brand-name is only on screen before sign-in
    const rule = /\n\s+\.brand-mark-name\s*\{[^}]*animation:\s*brandSheen[^;]*;/.exec(css);
    expect(rule).not.toBeNull();
    expect(rule![0]).not.toMatch(/infinite/);
  });
  it('the connection dot pulses with a transform/opacity ring, not an infinite box-shadow animation', () => {
    expect(app).not.toMatch(/glowPulse/);
    expect(css).not.toMatch(/@keyframes glowPulse/);
    const ping = /@keyframes statusPing\s*\{([^\n]*)\}/.exec(css);
    expect(ping).not.toBeNull();
    expect(ping![1]).toMatch(/transform/);
    expect(ping![1]).not.toMatch(/box-shadow|background-position|width|height|top|left/);
  });
  it('the HOSxP import screen (kept open while a day is cut) animates only transform/opacity in its infinite loops', () => {
    for (const name of ['rcRing', 'rcSweep']) {
      const k = new RegExp('@keyframes ' + name + '\\s*\\{([^\\n]*)\\}').exec(css);
      expect(k, name).not.toBeNull();
      expect(k![1]).toMatch(/transform/);
      expect(k![1]).not.toMatch(/box-shadow|background-position|width|height|top|left/);
    }
    expect(css).not.toMatch(/\.rc-status::after[^}]*animation:\s*shimmer/);
  });
});
