import { MedText } from '../components/SameName';
import { NearSpelling, isNearOnly } from '../components/SearchNotes';
import { findDrugs } from '../utils/drugSearch';
import { iconText } from '../components/Glyph';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ScreenIntro } from '../components/ScreenIntro';
import { useApp } from '../store/AppContext';
import { daysUntil, wardOf, binFor, binDisplayAll, isSharedMed } from '../store/selectors';
import { parseBinRange, binInRange, binSortKey, binCompare } from '../utils/binRange';
import { lotLabel, expLabel } from '../utils/format';
import { QrCode } from '../components/QrCode';
import { encodeQr } from '../utils/qr';
import { shortLabelName, fitSingleLineFontSizePx, splitTitleForDisplay, planStripTitle } from '../utils/labelName';
import { SearchInput } from '../components/SearchInput';
import { MedDot } from '../components/MedDot';
import { LOCS, FRIDGE_LOCS } from '../data/locations';
import type { LabelType, Med, Ward } from '../types';

// Mirrors print.ts's MAX_TITLE_PT/MIN_TITLE_PT (its pt values, here in px since the preview
// card isn't a fixed physical size — it stretches to whatever width mobile/tablet gives it).
const TITLE_MAX_PX = 24; // mirrors print.ts MAX_TITLE_PT (21 → 24)
const TITLE_MIN_PX = 7;
// Bin/shelf code — mirrors print.ts's MAX_BINCODE_PT/MIN_BINCODE_PT. A long code (e.g. a HAD
// sub-shelf code like "HAD1-1") used to sit at a fixed 12.5px and wrap onto a second line,
// visibly overflowing the yellow bin tag's fixed-width box — see AutoFitText below.
const BIN_MAX_PX = 12.5;
// Lower floor than the title's — matches print.ts's MIN_BINCODE_PT (a supporting field, not
// the primary read; still reads clearly bold on the solid yellow tag at this size).
const BIN_MIN_PX = 6;

/** Auto-fits `text` to the largest font size that renders it on a single line within its own
 * box, same technique print.ts uses for the real printout (see its titleFontSizePt/
 * bincodeFontSizePt) — measures the box's actual rendered width (via ResizeObserver, since
 * this card's width is responsive, not a fixed mm size like the print CSS) and asks
 * fitSingleLineFontSizePx() for the largest font that fits it, instead of a fixed size that
 * can wrap or overflow for a longer-than-usual name/code. `white-space: nowrap` +
 * `text-overflow: ellipsis` stays as the backstop for text still too dense at `minPx`. */
function AutoFitText({ text, maxPx, minPx, color, style }: { text: string; maxPx: number; minPx: number; color: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fontSize, setFontSize] = useState(maxPx);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const width = el.clientWidth;
      if (width > 0) setFontSize(fitSingleLineFontSizePx(text, width, maxPx, minPx));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, maxPx, minPx]);

  return (
    <div
      ref={ref}
      className="clip1"
      style={{ fontSize, fontWeight: 800, lineHeight: 1.2, color, ...style }}
    >
      {text}
    </div>
  );
}

/** Same auto-fit sizing as AutoFitText, but for the strip title specifically — splits the text
 * into a shrinkable/ellipsis-able name span and a dose span that's never allowed to truncate
 * (see labelName.ts's splitTitleForDisplay() for why: a name too dense to fit even at
 * TITLE_MIN_PX used to let the ellipsis eat the dose itself, since shortLabelName() always
 * puts it at the end of the string — exactly the one thing a shelf label must never lose).
 * Mirrors print.ts's `.strip .title`/`.tname`/`.tdose` markup so this preview matches what
 * actually prints. */
function AutoFitTitle({ text, color }: { text: string; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [plan, setPlan] = useState<{ px: number; scaleX: number }>({ px: TITLE_MAX_PX, scaleX: 1 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const width = el.clientWidth;
      if (width > 0) setPlan(planStripTitle(text, width, TITLE_MAX_PX, TITLE_MIN_PX));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  const { name, dose } = splitTitleForDisplay(text);
  // Mirrors print.ts's .strip .title/.tin/.tname/.tdose: one line, full height, squeezed horizontally (scaleX) as far as planStripTitle allows.
  return (
    <div ref={ref} style={{ fontSize: plan.px, fontWeight: 800, lineHeight: 1.2, color, display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap', overflow: 'hidden', minWidth: 0 }}>
      <span style={{ flex: 'none', display: 'inline-flex', alignItems: 'baseline', transformOrigin: '50% 50%', transform: plan.scaleX < 1 ? `scaleX(${plan.scaleX})` : undefined }}>
        <span>{name}</span>
        {dose && <span style={{ flex: 'none', marginLeft: 3, color: '#245a59' }}>{dose}</span>}
      </span>
    </div>
  );
}

const TABS: [LabelType, string][] = [['med', 'ฉลากตัวยา'], ['lot', 'ฉลาก lot'], ['loc', 'ฉลากชั้นวาง']];

// Mirrors AppContext.tsx's printLabels() own printTag() exactly — this preview has to show the
// same combined "HIGH ALERT · 🧊 ตู้เย็น" line the real printout will, not just one or the other.
function printTag(m: Med): string {
  return [m.had ? 'HIGH ALERT' : '', m.fridge ? '🧊 ตู้เย็น' : ''].filter(Boolean).join(' · ');
}

// These preview cards are deliberately styled with literal colors (white background, #999
// borders) since they represent actual printed paper, not themed app chrome — this badge
// matches that same literal palette (and the literal ink colors print.ts uses for the same
// badge on the real printout), rather than the app's dark-mode-aware --ipd/--green tokens.
// `onYellow` — the shelf-strip preview's bin tag sits on a solid yellow background (matches
// print.ts's .strip .bin); the default pastel fill would wash out there, so that variant gets
// an opaque white pill for real contrast, same fix as print.ts's stripWardBadge().
function printWardBadge(ward?: Ward, onYellow?: boolean) {
  if (!ward) return null;
  const ipd = ward === 'ipd';
  return (
    <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '.03em', padding: '1px 5px', borderRadius: 10, background: onYellow ? '#fff' : ipd ? '#e9e6fb' : '#e1efe5', color: ipd ? '#4a3fb5' : '#0e3a20' }}>
      {ipd ? 'IPD' : 'OPD'}
    </span>
  );
}

export default function LabelsScreen() {
  const { state, setLabelType, setLocScope, setLabelWardScope, toggleLabelSelected, selectAllLabels, clearLabelSelected, printLabels, warn } = useApp();
  const [pickerQuery, setPickerQuery] = useState('');
  // OPD/IPD ward tabs removed — one combined list; a shared med's label shows its default
  // (OPD-side) shelf code via binFor()'s own fallback.
  const activeMeds = state.meds.filter((m) => m.active);
  // Mirrors printLabels()'s own "empty picker = print everything" rule exactly (see
  // AppContext.tsx) — this preview has to agree with what the button below it actually prints,
  // or someone could pick a handful of drugs, see the preview still show the whole formulary
  // (or vice versa), and print the wrong set without any way to tell beforehand.
  const selectedIds = Object.keys(state.labelSelected).filter((id) => state.labelSelected[id]);
  const selectedSet = new Set(selectedIds);
  const meds = selectedSet.size === 0 ? activeMeds : activeMeds.filter((m) => selectedSet.has(m.id));
  const chip = (active: boolean) => ({ border: active ? '1px solid var(--green)' : '1px solid var(--border)', background: active ? 'var(--grad-brand)' : 'var(--bg-card)', color: active ? '#fff' : 'var(--ink)' });
  // The real physical shelf sides this med prints a label for — mirrors printLabels()'s own
  // sides/scoping logic in AppContext.tsx exactly (see labelWardScope's doc comment there). A
  // shared med with a distinct binIpd has TWO real sides (OPD + IPD); a non-shared med has
  // exactly one. 'all' scope keeps both; scoped to one ward keeps only the side(s) that match —
  // a med whose only side doesn't match contributes nothing at all. Moved above binOf/
  // binCodesOf (was originally declared only for the row/count computation further down) so
  // the picker's own search/display can be scoped by ward too — see the bug fix on binOf below.
  const medSides = (m: (typeof meds)[number]) => {
    const sides: { ward: Ward; bin: string }[] = isSharedMed(m) && m.binIpd
      ? [{ ward: 'opd', bin: m.bin }, { ward: 'ipd', bin: m.binIpd }]
      : [{ ward: wardOf(m), bin: binFor(m, wardOf(m)) }];
    return state.labelWardScope === 'all' ? sides : sides.filter((s) => s.ward === state.labelWardScope);
  };
  // Real-world request: "อยากเลือกยาที่ปริ้นตามรหัสชั้นวางยาได้" — printing a whole shelf/bin's
  // worth of QR labels in one batch (e.g. re-organizing shelf "J4", or printing every code for
  // one aisle) needs picking meds by shelf code, not just by name. The bin code shown here
  // matches whichever code this screen is actually about to print: `binSub` on the substock
  // shelf-strip tab (ฉลากชั้นวาง → substock), `binDisplayAll` (both OPD/IPD sides, e.g. "A1/B2")
  // everywhere else — so typing a bin code here selects exactly what a person standing at that
  // physical shelf would expect, never a code some OTHER tab happens to use for the same med.
  // Bug fix: "พอเลือก a1 ตอนนี้จะโชว์ทั้ง a1 ของชั้นวาง OPD และ IPD อยากให้เลือกได้ว่าจะให้โชว์
  // ชั้นวาง OPD หรือ IPD" — a shared med's OPD-side and IPD-side bin can be the SAME literal
  // code (e.g. both called "A1") even though they're two unrelated physical shelves, so a plain
  // combined binDisplayAll() ("M6/A1") made searching "a1" surface both sides regardless of the
  // เฉพาะ OPD/เฉพาะ IPD chips above — those chips already existed and already scope what
  // actually prints (see medSides()), they just never reached this picker's own search/display.
  // Routing through medSides() here scopes both to match: with เฉพาะ OPD selected, a med whose
  // only matching side is its IPD "A1" now shows no bin at all here (and won't match "a1").
  const binOf = (m: (typeof activeMeds)[number]) =>
    state.labelType === 'loc' && state.locScope === 'sub' ? (m.binSub || '')
    : state.labelType === 'med' ? medSides(m).map((s) => s.bin).join('/')
    : binDisplayAll(m);
  // Every individual real bin code `m` sits in, kept SEPARATE (unlike binOf()'s combined
  // "A1/B2" display string) — a range check needs to test each side on its own, since a shared
  // med's OPD/IPD codes are two unrelated shelf positions that just happen to print on one row.
  // Same ward-scoping fix as binOf() above, for the same reason.
  const binCodesOf = (m: (typeof activeMeds)[number]): string[] =>
    state.labelType === 'loc' && state.locScope === 'sub'
      ? (m.binSub ? [m.binSub] : [])
      : state.labelType === 'med'
      ? medSides(m).map((s) => s.bin)
      : [m.bin, ...(m.binIpd ? [m.binIpd] : [])].filter(Boolean);
  const pickerQ = pickerQuery.trim().toLowerCase();
  // Real-world request: "อยากให้เลือกเป็นชุดชั้นวางยาได้ครับ เช่น A1-A7" — picking a whole run of
  // numbered bins to print in one batch, not just one bin code at a time. When the typed query
  // parses as a range (see binRange.ts — "A1-A7" or the "A1-7" shorthand), switch from plain
  // substring search to matching every med with a bin code inside that range, sorted by shelf
  // number so the list reads in physical shelf order instead of formulary order. A much higher
  // cap than the name-search default: the whole point of a range is bulk-selecting everything
  // in it, which can easily be more than the "browsing to find one drug" cap makes sense for.
  const pickerRange = parseBinRange(pickerQuery);
  const pickerMatches = pickerRange
    ? activeMeds
        .filter((m) => binCodesOf(m).some((c) => binInRange(c, pickerRange)))
        .sort((a, b) => Math.min(...binCodesOf(a).map(binSortKey)) - Math.min(...binCodesOf(b).map(binSortKey)))
    : pickerQ
    ? findDrugs(activeMeds.map((m) => ({ m, name: m.name, code: m.code, bin: binOf(m) })), pickerQuery, 20).map((x) => x.m) // only the shelf code of the chosen side (OPD/IPD) counts
    : [];

  // The substock shelf-strip labels (labelType 'loc' + locScope 'sub') are per-med shelf-strip
  // labels too — same style/shape as ฉลากตัวยา, just keyed off Med.binSub instead of bin/binIpd
  // — so both render with the "strip" layout below, and this flag decides that in one place.
  const isStrip = state.labelType === 'med' || (state.labelType === 'loc' && state.locScope === 'sub');
  // Only meds that actually have a substock rack assigned print anything here — there's no
  // generic "empty substock slot" label the way floor's ฉลากชั้นวาง has (see the bug-fix note
  // in printLabels' locScope==='sub' branch, AppContext.tsx, for why: a shelf-strip label needs
  // a real drug name on it, and a med with no binSub set has no code to put there yet).
  const subMeds = meds.filter((m) => !m.noSubstock && m.binSub);

  const medIds = new Set(meds.map((m) => m.id));
  const wardLots = state.lots.filter((l) => medIds.has(l.medId));
  // medSides() itself now lives above, next to binOf/binCodesOf (see the bug-fix note there) —
  // reused as-is here for the row/count computation below.
  // Bug fix: this used to hide the OPD/IPD badge specifically for a shared med ("no single real
  // ward, showing one would misrepresent it") — true when this rendered ONE row per med, but
  // print.ts's real output already puts a distinct row per SIDE with a real, unambiguous ward
  // each (see printLabels()), so the preview was quietly showing less than what actually
  // prints. Now that this renders one row per real side too, every row has a genuine ward —
  // always show it, which also happens to be exactly what tells two sides of the same drug
  // apart when labelWardScope is 'all' and both are mixed into the same preview.
  // Bug fix (preview parity): mirrors AppContext.tsx's printLabels() own shelf-order fix (see
  // binCompare()'s doc comment, binRange.ts) — the preview must show the same physical-shelf
  // order the real printout now does, not plain formulary order, or someone checking the preview
  // before printing would see a different order than what actually comes out of the printer.
  // Bug fix (efficiency): only `rows` below (labelType === 'lot' branch) ever reads this —
  // computing it unconditionally meant every keystroke in the med-picker search box (its own
  // local state, re-rendering this whole screen) re-sorted every ward lot against a nested
  // meds.find() lookup even while viewing the ฉลากตัวยา/ฉลากชั้นวาง tabs, where the result was
  // thrown away. Gating it the same way `rows` itself is gated below skips that dead work.
  const wardLotsShelfOrdered = state.labelType !== 'lot' ? [] : [...wardLots].sort((a, b) => {
    const ma = meds.find((x) => x.id === a.medId);
    const mb = meds.find((x) => x.id === b.medId);
    return binCompare(ma?.binSub || ma?.bin || '', mb?.binSub || mb?.bin || '');
  });
  const rows = state.labelType === 'med'
    ? meds.flatMap((m) => medSides(m).map((s) => ({ code: m.code, bin: s.bin, payload: encodeQr('med', m.code), title: shortLabelName(m.name), sub: 'หน่วย ' + m.unit + ' · ชั้น ' + s.bin, tag: printTag(m), tagColor: m.had ? 'var(--had)' : 'var(--fridge)', ward: s.ward as Ward | undefined }))).sort((a, b) => binCompare(a.bin || '', b.bin || '')).slice(0, 8)
    : state.labelType === 'lot'
    ? wardLotsShelfOrdered.slice(0, 8).map((l) => {
        const m = meds.find((x) => x.id === l.medId);
        // Bug fix (patient safety, preview parity): mirrors AppContext.tsx's printLabels() own
        // matching fix — the preview must show the same combined "HIGH ALERT · ใกล้หมดอายุ" tag
        // the real printout now does, not silently drop HAD status for a lot label. Also fixed
        // the boundary to `<=`, matching every other near-expiry check in the app (was `<`,
        // excluding a lot exactly `expiryWarnDays` days out that every KPI/report total already
        // counts as at-risk).
        // A lot with no recorded expiry (real-world request: "...ไม่ต้องบังคับให้ใส่ Lot และวัน
        // หมดอายุ...") can't be flagged near-expiry at all — left off the tag rather than guessed.
        const lotTag = [m?.had ? 'HIGH ALERT' : '', l.exp != null && daysUntil(l.exp) <= warn() ? 'ใกล้หมดอายุ' : ''].filter(Boolean).join(' · ');
        return { code: l.code, bin: undefined as string | undefined, payload: encodeQr('lot', l.code), title: m ? m.name : '—', sub: 'lot ' + lotLabel(l.lotNo) + ' · exp ' + expLabel(l.exp), tag: lotTag, tagColor: m?.had ? 'var(--had)' : 'var(--amber)', ward: m && !isSharedMed(m) ? wardOf(m) : undefined };
      })
    : state.locScope === 'sub'
    ? [...subMeds].sort((a, b) => binCompare(a.binSub || '', b.binSub || '')).slice(0, 8).map((m) => ({ code: m.code, bin: m.binSub, payload: encodeQr('med', m.code), title: shortLabelName(m.name), sub: 'หน่วย ' + m.unit + ' · substock ' + m.binSub, tag: printTag(m), tagColor: m.had ? 'var(--had)' : 'var(--fridge)', ward: undefined as Ward | undefined }))
    : state.locScope === 'fridge'
    ? FRIDGE_LOCS.map(([code, name]) => ({ code: 'LOC-' + code, bin: undefined as string | undefined, payload: encodeQr('loc', 'LOC-' + code), title: '🧊 ' + name, sub: 'สแกนเพื่อเปิดรายการยาในตู้นี้', tag: '', tagColor: 'var(--fridge)', ward: undefined as Ward | undefined }))
    : LOCS.map((b) => ({ code: 'LOC-' + b, bin: undefined as string | undefined, payload: encodeQr('loc', 'LOC-' + b), title: 'ชั้นจ่ายยา ' + b, sub: 'หน้างาน OPD · สแกนเพื่อเปิดรายการในชั้นนี้', tag: '', tagColor: 'var(--muted)', ward: undefined as Ward | undefined }));

  // Bug fix: printLabels() (AppContext.tsx) emits TWO label rows for a shared med that has a
  // distinct binIpd — one per real shelf spot (OPD + IPD) — but this count used to just be
  // meds.length, silently undercounting the "พิมพ์ฉลากทั้งชุด (N ดวง)" button whenever the
  // formulary has any such shared meds. That number is what someone actually buying/counting
  // out A4 sticker sheets relies on before printing, so it has to match what really prints.
  // Now routed through medSides() so a ward-scoped print (labelWardScope !== 'all') counts
  // correctly too — a shared med scoped to one ward contributes exactly 1, not 2.
  const medLabelCount = meds.reduce((n, m) => n + medSides(m).length, 0);
  const labelCount = state.labelType === 'lot' ? wardLots.length : state.labelType === 'med' ? medLabelCount : state.locScope === 'sub' ? subMeds.length : state.locScope === 'fridge' ? FRIDGE_LOCS.length : LOCS.length;

  return (
    <div style={{ padding: '14px 14px 24px', animation: 'fade .18s' }}>
      <ScreenIntro icon="🏷️" title="พิมพ์ฉลาก QR 3 ชนิด: ตัวยา · lot · ชั้นวาง">ยังไม่มี QR ติดที่ยาและชั้นวาง — เริ่มจากพิมพ์ฉลาก 3 ชนิดนี้ รหัสถูกสร้างจาก master data โดยตรง เป็น QR จริงที่กล้องมือถือ/แท็บเล็ตสแกนได้ทันทีหลังติด</ScreenIntro>
      <div style={{ display: 'flex', gap: 7, marginBottom: 9 }}>
        {TABS.map(([t, label]) => (
          <button key={t} className="chip" style={{ ...chip(state.labelType === t), flex: 1, textAlign: 'center', minHeight: 42 }} onClick={() => setLabelType(t)}>{label}</button>
        ))}
      </div>

      {/* Only shows on the ฉลากตัวยา tab — lets someone print just one ward's shelf-strip
          labels instead of always getting a shared med's OPD+IPD pair mixed into one sheet.
          See AppState.labelWardScope's doc comment for why this exists. */}
      {state.labelType === 'med' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
          <button className="chip" style={{ ...chip(state.labelWardScope === 'all'), flex: 1, minHeight: 40 }} onClick={() => setLabelWardScope('all')}>ทั้งหมด (OPD+IPD)</button>
          <button className="chip" style={{ ...chip(state.labelWardScope === 'opd'), flex: 1, minHeight: 40 }} onClick={() => setLabelWardScope('opd')}>เฉพาะ OPD</button>
          <button className="chip" style={{ ...chip(state.labelWardScope === 'ipd'), flex: 1, minHeight: 40 }} onClick={() => setLabelWardScope('ipd')}>เฉพาะ IPD</button>
        </div>
      )}

      {/* Only shows on the ฉลากชั้นวาง tab — floor keeps the original generic (drug-less) shelf-
          frame labels, substock switches to real per-med shelf-strip labels (see isStrip). */}
      {state.labelType === 'loc' && (
        <>
          <div style={{ display: 'flex', gap: 7, marginBottom: 8 }}>
            <button className="chip" style={{ ...chip(state.locScope === 'floor'), flex: 1, minHeight: 40 }} onClick={() => setLocScope('floor')}>ชั้นวางหน้างาน (floor)</button>
            <button className="chip" style={{ ...chip(state.locScope === 'sub'), flex: 1, minHeight: 40 }} onClick={() => setLocScope('sub')}>ชั้นวาง substock</button>
            <button className="chip" style={{ ...chip(state.locScope === 'fridge'), flex: 1, minHeight: 40 }} onClick={() => setLocScope('fridge')}>{iconText('🧊 ตู้เย็น')}</button>
          </div>
          {state.locScope === 'sub' && (
            <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 12 }}>
              แสดงเฉพาะยาที่กำหนด "ชั้นวาง substock" ไว้แล้ว (ตั้งได้ที่หน้าจัดการยา) — แต่ละดวงมี
              QR + ชื่อยา + ขนาดยา เหมือนฉลากตัวยาหน้างาน แค่โชว์รหัสชั้น substock แทน
            </div>
          )}
          {state.locScope === 'fridge' && (
            <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 12 }}>
              ฉลากตำแหน่งตู้เย็นของห้องยา 4 ตู้ (คลังวัคซีน/คลังยา/บริการ 1/บริการ 2) — พิมพ์ติดตัวตู้ได้ทันที
              ก่อนจะผูกยาเข้ากับตู้ไหนก็ได้ กรอกรหัสตู้ (เช่น FR-VAC1) ลงช่อง "ชั้นวาง"/"ชั้นวาง substock"
              ของยานั้นที่หน้าจัดการยา เพื่อให้สแกนแล้วเจอยาถูกตัว
            </div>
          )}
        </>
      )}

      {/* The picker below is per-med, so it applies to ฉลากตัวยา/ฉลาก lot and to ฉลากชั้นวาง's
          substock mode (also per-med now) — only floor's ฉลากชั้นวาง stays location-only. */}
      {(state.labelType !== 'loc' || state.locScope === 'sub') && (
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>เลือกยาเฉพาะบางตัว (ไม่บังคับ)</div>
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5, marginBottom: 8 }}>
            {selectedSet.size > 0
              ? `เลือกไว้ ${selectedSet.size} รายการ — ปุ่มพิมพ์ด้านล่างจะพิมพ์เฉพาะที่เลือกเท่านั้น`
              : 'ไม่เลือกเลย = พิมพ์ทั้งหมด (ค่าเริ่มต้น) — ค้นหาด้วยชื่อยา, รหัสชั้นวางเดียว (เช่น "J4") หรือทั้งชุด (เช่น "A1-A7") แล้วติ๊กหรือกด "เลือกทั้งหมดที่ค้นเจอ"'}
          </div>
          <SearchInput value={pickerQuery} onChange={setPickerQuery} placeholder="ชื่อยา, รหัสชั้น (J4) หรือช่วงชั้น (A1-A7)" style={{ marginBottom: pickerMatches.length || selectedSet.size ? 9 : 0 }} />
          {!pickerRange && pickerMatches.length > 0 && <NearSpelling show={isNearOnly(state.meds, pickerQuery)} q={pickerQuery} />}
          {pickerMatches.length > 0 && (
            <>
              <button
                onClick={() => selectAllLabels(pickerMatches.map((m) => m.id))}
                style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--ink)', padding: '6px 10px', borderRadius: 8, fontSize: 11.5, fontWeight: 600, marginBottom: 8 }}
              >
                เลือกทั้งหมดที่ค้นเจอ ({pickerMatches.length})
              </button>
              <div style={{ border: '1px solid var(--border-soft)', borderRadius: 10, maxHeight: 240, overflowY: 'auto' }}>
                {pickerMatches.map((m) => {
                  const on = !!state.labelSelected[m.id];
                  const bin = binOf(m);
                  return (
                    <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 11px', borderBottom: '1px solid var(--border-soft)', cursor: 'pointer', background: on ? 'var(--green-tint)' : undefined }}>
                      <input type="checkbox" checked={on} onChange={() => toggleLabelSelected(m.id)} style={{ width: 17, height: 17, flex: 'none' }} />
                      <span style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}><MedDot code={m.code} /> <span style={{ overflowWrap: 'anywhere', lineHeight: 1.35 }}><MedText m={m} /></span></span>
                      {bin && <span className="muted" style={{ fontSize: 11, fontWeight: 700, flex: 'none', background: 'var(--bg-subtle)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 6px' }}>{bin}</span>}
                    </label>
                  );
                })}
              </div>
            </>
          )}
          {/* Bug fix (found reviewing the screen for clarity, not reported): a query that
              matched nothing used to render nothing at all — indistinguishable from "still
              typing" or, worse for the range syntax just added, from "did it even understand
              this as a range?" A person typing "A1-A7" with a typo'd prefix or a shelf nobody's
              assigned yet deserves to be told that, not silent blankness. Named differently for
              a parsed-but-empty range vs an ordinary no-match, since those mean different things
              to fix (wrong bin codes vs a genuine typo). */}
          {pickerQuery.trim() && pickerMatches.length === 0 && (
            <div className="muted" style={{ fontSize: 12, textAlign: 'center', padding: '10px 4px' }}>
              {pickerRange
                ? `ช่วง ${pickerRange.prefix}${pickerRange.from}-${pickerRange.prefix}${pickerRange.to} — ไม่พบยาที่มีรหัสชั้นวางอยู่ในช่วงนี้`
                : 'ไม่พบยาที่ตรงกับ "' + pickerQuery.trim() + '"'}
            </div>
          )}
          {selectedSet.size > 0 && (
            <button
              onClick={clearLabelSelected}
              style={{ width: '100%', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--red)', padding: '9px 10px', borderRadius: 9, fontSize: 12.5, fontWeight: 600, marginTop: 9 }}
            >
              ล้างที่เลือกทั้งหมด ({selectedSet.size})
            </button>
          )}
        </div>
      )}

      {/* Bug-adjacent fix: the preview below always caps at 8 cards (rendering all 585+ QR
          codes live would be needless work for a page whose only real job is "does this look
          right before I print"), but nothing ever said so — a busy formulary made it read as
          "the app only made 8 labels", when the print button underneath already prints every
          one. Only shown once there's actually a gap between what's previewed and what prints. */}
      {labelCount > rows.length && (
        <div className="muted" style={{ fontSize: 11, marginBottom: 9 }}>แสดงตัวอย่าง {rows.length} จาก {labelCount} รายการ — ปุ่มพิมพ์ด้านล่างพิมพ์ครบทุกรายการ</div>
      )}
      {isStrip ? (
        <div className="stagger strip-list" style={{ marginBottom: 14 }}>
          {/* Bug fix (readability): mirrors print.ts's strip layout exactly (see its markup
              comment) — the med code moved from beside the title down under the QR (small,
              it's a scan-in-by-hand fallback, not a primary read), and the OPD/IPD badge moved
              off the title row onto the bin tag itself, freeing that whole row for the name +
              HIGH ALERT tag to render bigger. */}
          {rows.map((r, i) => (
            <div key={i} style={{ background: '#fff', border: '1px solid #999', borderRadius: 8, marginBottom: 7, display: 'flex', alignItems: 'stretch', height: 64, overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,.04)' }}>
              <div style={{ flex: 'none', width: 36, background: '#f5c518', color: '#1a1a1a', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, textAlign: 'center', padding: '3px 2px', borderRight: '1px solid #d9ac00' }}>
                <AutoFitText text={r.bin || ''} maxPx={BIN_MAX_PX} minPx={BIN_MIN_PX} color="#1a1a1a" style={{ width: '100%' }} />
                {printWardBadge(r.ward, true)}
              </div>
              <div style={{ flex: 'none', padding: '0 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <QrCode value={r.payload} size={41} />
                <span style={{ fontSize: 8, color: '#6b6b6b', fontWeight: 600, letterSpacing: '.02em', marginTop: 2 }}>{r.code}</span>
              </div>
              {/* Bug fix: this div never actually had `flex: 1` — unlike print.ts's real
                  `.strip .meta { flex: 1; ... }` it was supposed to mirror — so it only ever
                  hugged its own content width instead of filling the row's remaining space.
                  Harmless while the title was left-aligned (nothing visibly needed the extra
                  width), but it meant AutoFitTitle's centering had no actual room to center
                  within, and its clientWidth-based font measurement wasn't matching the real
                  print box width either. */}
              <div style={{ flex: 1, minWidth: 0, padding: '4px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'center', borderLeft: '1px solid #e5e5e0' }}>
                <AutoFitTitle text={r.title} color="#14231a" />
                {r.tag && <div style={{ fontSize: 13, color: r.tagColor, fontWeight: 800, marginTop: 2, textAlign: 'center' }}>{r.tag}</div>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid-2 tablet-2 stagger" style={{ marginBottom: 14, gridTemplateColumns: 'repeat(2,1fr)' }}>
          {rows.map((r, i) => (
            <div key={i} style={{ background: '#fff', border: '1px solid #cfd1c8', borderRadius: 8, padding: 10, display: 'flex', gap: 10, alignItems: 'center' }}>
              <div style={{ flex: 'none' }}><QrCode value={r.payload} size={52} /></div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ fontSize: 9.5, letterSpacing: '.08em', color: 'var(--muted)', fontWeight: 600 }}>{r.code}</span>
                  {printWardBadge(r.ward)}
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.25, marginTop: 2 }}>{r.title}</div>
                <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{r.sub}</div>
                {r.tag && <div style={{ fontSize: 10, color: r.tagColor, fontWeight: 700, marginTop: 2 }}>{r.tag}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
      <button onClick={printLabels} className="btn-primary" style={{ width: '100%', padding: 15, borderRadius: 11, fontSize: 15, minHeight: 52 }}>
        {(state.labelType !== 'loc' || state.locScope === 'sub') && selectedSet.size > 0 ? 'พิมพ์ยาที่เลือก' : 'พิมพ์ฉลากทั้งชุด'} ({labelCount} ดวง · A4 กระดาษสติกเกอร์)
      </button>
      <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 11 }}>
        พิมพ์ลงกระดาษ A4 แล้วตัดติดหน้ายา/lot/ชั้นวางได้เลย — QR แต่ละดวงสแกนด้วยกล้องมือถือหรือแท็บเล็ตผ่านปุ่ม ▣ ในหน้ารับเข้า/เติมหน้างานได้ทันที
        {isStrip && <> ฉลากตัวยาพิมพ์ที่ขนาดจริง 2×10 ซม. ต่อดวง — 1 แผ่น A4 จุ 28 ดวงพอดี (2 คอลัมน์ × 14 แถว)</>}
      </div>
    </div>
  );
}
