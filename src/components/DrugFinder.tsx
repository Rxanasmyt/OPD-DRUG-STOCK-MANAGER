import { Glyph } from './Glyph';
import { useMemo, useState } from 'react';
import { useApp } from '../store/AppContext';
import { floorMinOf, usesSubstock } from '../store/selectors';
import { nf } from '../utils/format';
import { SearchInput } from './SearchInput';
import { MedDot } from './MedDot';

/** Find a drug by name, code, shelf code or warehouse code (or scan its QR) and open its overview sheet — the "ดูยาตัวนี้ตอนนี้เป็นยังไง" box on Home. */
export function DrugFinder() {
  const { state, sub, openLookup, openScanSearch } = useApp();
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return state.meds
      .filter((m) => m.active && [m.name, m.code, m.bin, m.binIpd, m.binSub, m.whCode].some((f) => (f || '').toLowerCase().includes(s)))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(s)) - Number(a.name.toLowerCase().startsWith(s)) || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [q, state.meds]);

  return (
    <div data-testid="drug-finder" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <SearchInput value={q} onChange={setQ} placeholder="ค้นหายา ชื่อ · รหัส · ชั้นวาง" ariaLabel="ค้นหายา — ชื่อ รหัส หรือชั้นวาง (ดูยอดหน้างาน/substock ทันที)" style={{ flex: 1, minWidth: 0 }} />
        <button onClick={() => openScanSearch('viewMed')} title="สแกน QR ค้นหายา" aria-label="สแกน QR ค้นหายา" className="btn-outline" style={{ flex: 'none', width: 48, borderRadius: 12, display: 'grid', placeItems: 'center' }}><Glyph e="scan" size={22} /></button>
      </div>
      {q.trim() && (
        <div style={{ marginTop: 8, border: '1px solid var(--border-soft)', borderRadius: 12, overflow: 'hidden', background: 'var(--bg-card)' }}>
          {hits.length === 0 && <div className="muted" style={{ fontSize: 12.5, padding: '12px 14px' }}>ไม่พบยาที่ตรงกับ “{q.trim()}”</div>}
          {hits.map((m, i) => {
            const subNow = usesSubstock(m) ? sub(m.id) : null;
            const low = m.parFloor > 0 && m.floor < floorMinOf(m);
            return (
              <button
                key={m.id}
                data-testid="finder-hit"
                onClick={() => { openLookup(m.id); setQ(''); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 9, textAlign: 'left', border: 0, borderTop: i ? '1px solid var(--border-soft)' : 0, background: 'transparent', padding: '10px 12px', minHeight: 52, color: 'inherit' }}
              >
                <MedDot code={m.code} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 'var(--fs-med-name)', fontWeight: 700, lineHeight: 1.3 }}>{m.name}</span>
                  <span className="muted" style={{ fontSize: 11.5 }}>{m.bin ? 'ชั้น ' + m.bin : 'ไม่ระบุชั้น'}</span>
                </span>
                <span style={{ flex: 'none', textAlign: 'right', fontSize: 12, lineHeight: 1.45 }}>
                  <span style={{ display: 'block', fontWeight: 700, color: low ? 'var(--red)' : 'var(--ink)' }}>หน้างาน {nf(m.floor)}</span>
                  {subNow !== null && <span style={{ display: 'block' }} className="muted">substock {nf(subNow)}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
