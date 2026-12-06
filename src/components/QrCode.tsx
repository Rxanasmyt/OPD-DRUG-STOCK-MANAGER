import { useMemo } from 'react';
import { qrModules, qrPathD } from '../utils/qr';

const QUIET = 2; // quiet-zone modules, keeps it scannable near label edges

/** Real, scannable QR code — encodes `value` (a JSON payload from utils/qr.ts) and renders
 * the module matrix as inline SVG so it stays crisp at any print size and matches the
 * app's color language. One <path> per code (not one <rect> per module — ~420 DOM nodes each). */
export function QrCode({ value, size = 52 }: { value: string; size?: number }) {
  const modules = useMemo(() => qrModules(value), [value]);
  const d = useMemo(() => (modules ? qrPathD(modules, QUIET) : ''), [modules]);

  if (!modules) {
    return <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block', background: '#fff', borderRadius: 4 }} />;
  }

  const total = modules.size + QUIET * 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges" style={{ display: 'block', background: '#fff', borderRadius: 4 }}>
      <path d={d} fill="#12211a" />
    </svg>
  );
}
