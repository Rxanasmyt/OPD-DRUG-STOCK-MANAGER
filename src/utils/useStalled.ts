import { useEffect, useState } from 'react';

/** True once `value` has not moved for `ms` while `on`: time to say it is the connection, and to keep saying it until something moves again. */
export function useStalled(on: boolean, value: unknown, ms = 6000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => { setSlow(false); if (!on) return; const t = setTimeout(() => setSlow(true), ms); return () => clearTimeout(t); }, [on, value, ms]);
  return slow;
}
