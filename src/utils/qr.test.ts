import { describe, it, expect } from 'vitest';
import { encodeQr, parseQr, qrModules, qrPathD, qrSvgMarkup } from './qr';

describe('encodeQr / parseQr round-trip', () => {
  it('round-trips every payload type through JSON encoding', () => {
    for (const t of ['med', 'lot', 'loc'] as const) {
      const encoded = encodeQr(t, 'ABC-123');
      expect(parseQr(encoded)).toEqual({ t, id: 'ABC-123' });
    }
  });
});

describe('parseQr manual-entry fallback (damaged-label bare-code typing)', () => {
  it('infers type from a bare code prefix, forcing uppercase', () => {
    expect(parseQr('lot-0035-1')).toEqual({ t: 'lot', id: 'LOT-0035-1' });
    expect(parseQr('med-0035')).toEqual({ t: 'med', id: 'MED-0035' });
    expect(parseQr('loc-a1')).toEqual({ t: 'loc', id: 'LOC-A1' });
  });

  it('rejects unrecognized input rather than guessing', () => {
    expect(parseQr('')).toBeNull();
    expect(parseQr('   ')).toBeNull();
    expect(parseQr('not-a-real-code')).toBeNull();
    expect(parseQr('{"t":"bogus","id":"x"}')).toBeNull();
  });

  it('rejects a JSON payload missing a required field', () => {
    expect(parseQr('{"t":"med"}')).toBeNull();
    expect(parseQr('{"id":"MED-1"}')).toBeNull();
  });
});

describe('qrSvgMarkup / qrPathD (lean SVG)', () => {
  // Decode what we draw: rasterise the path back to a module grid and compare it with the real QR matrix — "lean" must not change a single module.
  const gridFromPath = (d: string, quiet: number, n: number) => {
    const g = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const x = +m[1]! - quiet, y = +m[2]! - quiet;
      for (let i = 0; i < +m[3]!; i++) g[y]![x + i] = true;
    }
    return g;
  };
  it('draws exactly the modules of the QR matrix', () => {
    for (const v of ['MED-0035', encodeQr('med', 'MED-0035'), encodeQr('lot', 'LOT-MED0141-U91YCK'), encodeQr('loc', 'LOC-ตู้ยา-1')]) {
      const modules = qrModules(v)!;
      const g = gridFromPath(qrPathD(modules, 3), 3, modules.size);
      for (let r = 0; r < modules.size; r++) for (let c = 0; c < modules.size; c++) expect(g[r]![c]).toBe(!!modules.get(r, c));
    }
  });
  it('is a single small <path>, not one <rect> per module', () => {
    const svg = qrSvgMarkup(encodeQr('lot', 'LOT-MED0141-U91YCK'), 120);
    expect(svg).not.toContain('<rect');
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg.length).toBeLessThan(6000); // was ~50 KB with a <rect> per module
    expect(svg).toContain('viewBox="0 0 35 35"'); // version-3 code (29 modules) + 3-module quiet zone each side
  });
  it('still decodes with a real QR reader', async () => {
    const jsQR = (await import('jsqr')).default;
    const modules = qrModules(encodeQr('med', 'MED-0035'))!;
    const quiet = 3, ppm = 6, total = modules.size + quiet * 2, W = total * ppm;
    const rgba = new Uint8ClampedArray(W * W * 4).fill(255);
    const g = gridFromPath(qrPathD(modules, quiet), quiet, modules.size);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const mx = Math.floor(x / ppm) - quiet, my = Math.floor(y / ppm) - quiet;
      if (mx >= 0 && my >= 0 && mx < modules.size && my < modules.size && g[my]![mx]) { const i = (y * W + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = 18; }
    }
    expect(jsQR(rgba, W, W)?.data).toBe(encodeQr('med', 'MED-0035'));
  });
});
