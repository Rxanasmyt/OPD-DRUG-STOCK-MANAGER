import { useState } from 'react';
import { hhmmBkk } from '../utils/format';

/** Nobody has touched the screen for a minute: the live lists rest to save the free daily quota (see dataSyncPaused), and what is on the screen stands as of that
 * moment. It used to say nothing, next to a green dot. Laid over the page and never in the way of a finger: the touch that wakes the lists must land where it was aimed. */
export default function SyncPaused({ paused }: { paused: boolean }) {
  const [since, setSince] = useState<number | null>(null);
  if (paused && since === null) setSince(Date.now());
  if (!paused && since !== null) setSince(null);
  if (!paused || since === null) return null;
  return <div className="sync-at"><span className="sync-paused" data-testid="sync-paused" role="status">ตัวเลข ณ {hhmmBkk(since)} น. · แตะจอเพื่ออัปเดต</span></div>;
}
