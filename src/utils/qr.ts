import QRCode from 'qrcode';

/**
 * Real QR payloads used across the app — printed on labels via <QrCode>, decoded back
 * by the camera scanner in <QrModal>/<QrScanner>. Kept intentionally tiny/stable so a
 * label printed today still scans correctly after a future data re-seed.
 */
export type QrType = 'med' | 'lot' | 'loc';
export interface QrPayload { t: QrType; id: string }

export function encodeQr(t: QrType, id: string): string {
  return JSON.stringify({ t, id });
}

/** Parses a decoded/typed-in code back into a payload. Accepts the JSON form produced by
 * encodeQr, and — for manual entry on a damaged label — a bare code like "MED-0035" or
 * "LOT-0035-1", inferring the type from its prefix. Returns null if unrecognized. */
export function parseQr(raw: string): QrPayload | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const obj = JSON.parse(s);
    if (obj && typeof obj === 'object' && typeof obj.id === 'string' && (obj.t === 'med' || obj.t === 'lot' || obj.t === 'loc')) {
      return { t: obj.t, id: obj.id };
    }
  } catch { /* not JSON — fall through to bare-code guess */ }
  const up = s.toUpperCase();
  if (up.startsWith('LOT-')) return { t: 'lot', id: up };
  if (up.startsWith('LOC-')) return { t: 'loc', id: up };
  if (up.startsWith('MED-')) return { t: 'med', id: up };
  return null;
}

/** QR module bitmap for `value`, shared by the on-screen <QrCode> component and the
 * server-less print-sheet renderer below so both stay pixel-identical. */
export function qrModules(value: string) {
  try {
    return QRCode.create(value, { errorCorrectionLevel: 'M' }).modules;
  } catch {
    return null;
  }
}

/** SVG path data for the dark modules, in MODULE units (1 module = 1 unit; the quiet zone is added by the caller via the viewBox): one
 * "M x y h<run> v1 h-<run> z" per horizontal run of dark modules instead of one <rect> per module. A 29×29 code is ~420 dark modules, i.e.
 * ~46 KB of <rect> markup (447 labels = a 23 MB print document, 53 KB per label, measured on the live app); runs in one path are ~3 KB and
 * render identically (same integer grid, crispEdges). Also keeps the on-screen preview to one DOM node per code instead of ~420. */
export function qrPathD(modules: { size: number; get(row: number, col: number): number | boolean }, quiet: number): string {
  const n = modules.size;
  let d = '';
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!modules.get(row, col)) { col++; continue; }
      const start = col;
      while (col < n && modules.get(row, col)) col++;
      const run = col - start;
      d += `M${start + quiet} ${row + quiet}h${run}v1h-${run}z`;
    }
  }
  return d;
}

/** Standalone `<svg>` markup for `value` at `sizePx` — used to build the print sheet
 * (a fresh window's HTML), where React isn't rendering. */
export function qrSvgMarkup(value: string, sizePx: number): string {
  const modules = qrModules(value);
  if (!modules) return '';
  const quiet = 3; // wider quiet zone than the on-screen preview — printed labels get handled,
  // creased, and shot under worse lighting than a phone screen, so give the scanner more
  // margin to lock on
  const total = modules.size + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" style="display:block;background:#fff"><path d="${qrPathD(modules, quiet)}" fill="#12211a"/></svg>`;
}
