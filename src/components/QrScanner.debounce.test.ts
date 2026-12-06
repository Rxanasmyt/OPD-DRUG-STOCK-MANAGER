import { describe, it, expect } from 'vitest';
import { makeDecodeDebounce } from './QrScanner';

describe('makeDecodeDebounce', () => {
  it('reports a code once while it stays in view, however long', () => {
    const fire = makeDecodeDebounce();
    expect(fire('MED-0001', 0)).toBe(true);
    for (let t = 100; t <= 10_000; t += 100) expect(fire('MED-0001', t)).toBe(false);
  });
  it('reports it again after it left the frame for more than the quiet window', () => {
    const fire = makeDecodeDebounce();
    expect(fire('MED-0001', 0)).toBe(true);
    expect(fire('MED-0001', 2000)).toBe(true);
  });
  it('a different code is reported at once, and so is going back to the first one', () => {
    const fire = makeDecodeDebounce();
    expect(fire('A', 0)).toBe(true);
    expect(fire('B', 50)).toBe(true);
    expect(fire('A', 100)).toBe(true);
  });
});
