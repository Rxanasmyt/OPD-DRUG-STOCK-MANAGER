import { FORM_LABEL, medForm, nameParts, type SameName } from './sameName';
import { qrSvgMarkup } from './qr';
import { fitSingleLineFontSizePx, splitTitleForDisplay, planStripTitle, MIN_CONDENSE } from './labelName';
import { fiscalYear, thDate } from './format';
import { binCompare } from './binRange';
import { escapeHtml, num, printDoc, shelf } from './printDoc';
import { printFontCss } from './printFont';
import { reqNameParts, reqUnit } from './reqColumns';
import { boxBreakdownLabel, emptyShelves } from '../store/selectors';
import { ROUTES, routeGroupLabel, type RouteType } from '../data/routes';
import type { DailyMetrics } from '../types';


export interface PrintLabel {
  payload: string;
  id: string;
  title: string;
  sub: string;
  tag?: string | undefined;
  /** Shelf/bin code (e.g. "J4") — when present, prints as a real shelf tag strip
   * (bin code + QR + name) matching the hospital's existing paper labels, instead of
   * the generic card layout used for lot/location sheets. */
  bin?: string | undefined;
  /** OPD and IPD versions of a drug deliberately share a name (own record, own bin/QR/par —
   * see wardOf/Ward) — printed without this, two labels reading the same name at a glance
   * would be indistinguishable once cut apart from their on-screen context. Shown on both
   * layouts whenever present. */
  ward?: 'opd' | 'ipd';
}

/** Drugs that share a name with another one (utils/sameName.ts), by name: on paper their strength stands in a box, and anything but a tablet or capsule (the unit column says those) has its form beside it. Set by AppProvider. */
let namesakes: ReadonlyMap<string, string> = new Map();
export function markForPrint(all: ReadonlyMap<string, SameName>): void {
  namesakes = new Map([...all.values()].map(({ med }) => { const k = medForm(med); return [med.name, k && k !== 'tab' && k !== 'cap' ? FORM_LABEL[k] : ''] as const; }));
}
const twinName = (name: string, unit: string, form: string): string => {
  const p = nameParts({ name, unit });
  return escapeHtml(p.name).replace(/\+(?=[A-Za-z])/g, '+<wbr>') + (p.strength ? ` <span style="border:0.3mm solid #000;border-radius:0.8mm;padding:0 0.8mm;font-weight:800;${p.strength.length < 16 ? 'white-space:nowrap' : ''}">${escapeHtml(p.strength)}</span>` : '') + (form ? ` <span style="font-weight:600;white-space:nowrap">${form}</span>` : '');
};
/** The name with its strength but without the unit, which has a place of its own on every form: "… 500 mg. เม็ด" left a lone "เม็ด" on a second line. */
const drug = (name: string, unit: string): string => { const twin = namesakes.get(name); if (twin) return twinName(name, unit, twin); const p = reqNameParts(name, unit); const dose = p.strength.length < 16 ? p.strength.replace(/ /g, '\u00a0') : p.strength; return escapeHtml(dose ? p.name + ' ' + dose : p.name).replace(/\+(?=[A-Za-z])/g, '+<wbr>'); };
const unitOf = (u: string): string => escapeHtml(reqUnit(u));
/** "💊 ยากิน" → "ยากิน": a form carries no pictures. */
const plainLabel = (s: string) => s.replace(/^[^A-Za-zก-๙]+/, '');

// Bug fix (readability/consistency): the title used to pick from a handful of discrete font
// sizes by character count (titleSizeStep/TITLE_PT_BY_STEP) and wrap onto up to 2 lines when a
// name ran long. Per what was asked, the strip title must always end in a single line — a
// wrapped second line made some labels visibly taller-reading / less uniform than others next
// to them on the same sheet. Single line means roughly half the width budget a 2-line wrap had,
// so the same discrete steps would either overflow or need a much more conservative (guessed)
// recalibration. Measuring the actual title with a real canvas (fitSingleLineFontSizePx) and
// scaling it to exactly fill the strip's real available width is correct for any name instead
// of a guess — see that function's doc comment. `.strip .title`'s CSS below still carries
// `text-overflow: ellipsis` as a hard backstop so an extreme outlier (past MIN_TITLE_PT, where
// shrinking further would be unreadable rather than useful) still visibly ends in one line
// instead of overflowing the box, it just loses its tail.
// Real-world request: printed shelf labels read a bit small, wanted "ขนาดใหญ่กว่านี้อีกนิด" —
// nudged from 19pt to 21pt. Titles are already auto-fit to the strip's real available width
// (fitSingleLineFontSizePx), so this only raises the ceiling for names short enough to hit it;
// anything longer still scales down from there same as before.
const MAX_TITLE_PT = 24; // 21 → 24 ("ทำให้ฟ้อนใหญ่กว่านี้"): a one-line title is ~10 mm tall at this size, the strip is 20 mm
const MIN_TITLE_PT = 7;
const PT_TO_PX = 96 / 72; // same CSS reference-px basis this stylesheet's mm/pt units resolve to
const MM_TO_PX = 96 / 25.4;
// .strip is 100mm wide: .bin (12mm + 0.3mm border) + .qrwrap (15mm QR + 1.7mm/0.9mm L/R
// margin = 17.6mm) + .meta's own L/R padding (2.8mm × 2) + its left border (0.25mm) all eat
// into it before any text — see the .strip/.bin/.qrwrap/.meta rules below. What's left for the
// title text itself: 100 − 12.3 − 17.6 − 5.6 − 0.25 = 64.25mm (unchanged from before .bin grew
// 0.5mm — that 0.5mm came out of .qrwrap's own margin, not the title's share). Recompute this
// if any of those widths change.
const STRIP_TITLE_MAX_WIDTH_PX = 67.65 * MM_TO_PX; // 100 − 12.3 (.bin) − 15.8 (.qrwrap: 14 mm QR + 1.8 mm margins) − 4 (.meta padding 2 × 2 mm) − 0.25 (border)
function titleFontSizePt(title: string): { pt: number; scaleX: number } {
  const plan = planStripTitle(title, STRIP_TITLE_MAX_WIDTH_PX, MAX_TITLE_PT * PT_TO_PX, MIN_TITLE_PT * PT_TO_PX);
  return { pt: plan.px / PT_TO_PX, scaleX: plan.scaleX };
}

// Bug fix: the bin/shelf code (e.g. "J4") sat at a fixed 12.5pt regardless of length — fine for
// the usual 2-3 char codes, but a longer sub-shelf code (e.g. this hospital's HAD sub-bins like
// "HAD1-1") wrapped onto a second line at that fixed size and visibly overflowed the yellow bin
// tag's fixed-width box (see .strip .bin below). Same fix as the title above: measure and fit
// to the box's real width instead of assuming every code is short.
const MAX_BINCODE_PT = 12.5;
// Lower floor than the title's — the shelf code is a supporting field, not the primary read,
// and 6pt bold on the solid yellow tag still reads clearly at arm's length (about the same
// scale as the 5–5.5pt ward badge/med code text already on this label).
const MIN_BINCODE_PT = 5;
// .strip .bin is 12mm wide with 1mm padding on every side and a 0.3mm right border (all inside
// its box-sizing: border-box width) — content width left for the code text itself:
// 12 − 1×2 − 0.3 = 9.7mm. Recompute this if .strip .bin's width/padding/border changes.
const STRIP_BINCODE_MAX_WIDTH_PX = 9.7 * MM_TO_PX;
/** A shelf code too long for one readable line goes on two, cut after a hyphen or slash (or where digits meet letters): "SUBHB-1-1" printed as "SUBHB-…", which names no shelf. */
export function binTagLines(bin: string): string[] {
  const code = bin.trim();
  if (code.length <= 6) return [code];
  const cuts = [...Array(code.length - 1).keys()].map((i) => i + 1).filter((i) => /[-/ ]/.test(code[i - 1]!) || (/\d/.test(code[i - 1]!) && /[A-Za-zก-๙]/.test(code[i]!)));
  const longest = (i: number) => Math.max(i, code.length - i);
  const at = cuts.length ? cuts.reduce((a, b) => (longest(b) < longest(a) ? b : a)) : Math.ceil(code.length / 2);
  return [code.slice(0, at).trim(), code.slice(at).trim()];
}
function binTag(bin: string): { pt: number; html: string } {
  const lines = binTagLines(bin);
  const px = Math.min(...lines.map((x) => fitSingleLineFontSizePx(x, STRIP_BINCODE_MAX_WIDTH_PX, MAX_BINCODE_PT * PT_TO_PX, MIN_BINCODE_PT * PT_TO_PX)));
  return { pt: px / PT_TO_PX, html: lines.map((x) => `<span>${escapeHtml(x)}</span>`).join('') };
}

/**
 * Opens a new tab with a real, printable A4 sticker sheet and triggers the browser print
 * dialog once it's laid out. Returns false if the popup was blocked, so the caller can tell
 * the user what happened.
 *
 * Two layouts, picked automatically per label:
 *  - shelf strip (has `bin`) — [bin code][QR][name] in one horizontal strip, sized and
 *    colored to match the hospital's existing shelf-edge labels, just with a scannable QR
 *    added in — meant to replace those directly.
 *  - card (no `bin`) — QR + code + name/sub, used for lot and floor-location sheets.
 */
export function printLabelSheet(labels: PrintLabel[], heading: string): boolean {
  const isStrip = labels.length > 0 && labels[0].bin != null;
  // Shelf strips print at their real physical size — 20mm × 100mm — 2 columns × 14 rows
  // fills an A4 sheet exactly (28 labels/page), matching what was asked for: consistent,
  // known-size labels that cut cleanly and line up with the shelf edge.
  const qrPx = isStrip ? 300 : 120;

  // Same OPD/green · IPD/purple convention used everywhere in the app (on-screen WardBadge,
  // HomeScreen, TransferScreen, etc.) — printed here as literal ink colors since paper
  // doesn't have a theme.
  const wardBadge = (w: PrintLabel['ward']) => w
    ? `<span class="wardtag" style="background:${w === 'ipd' ? '#e9e6fb' : '#e1efe5'};color:${w === 'ipd' ? '#4a3fb5' : '#0e3a20'}">${w === 'ipd' ? 'IPD' : 'OPD'}</span>`
    : '';
  // The shelf-strip's bin tag sits on a solid yellow background (see .strip .bin) — the
  // regular wardtag's pastel fill (built for a plain white card background) would wash out
  // against that yellow, so this variant gets an opaque white pill instead for real contrast.
  const stripWardBadge = (w: PrintLabel['ward']) => w
    ? `<span class="wardtag" style="background:#fff;color:${w === 'ipd' ? '#4a3fb5' : '#0e3a20'}">${w === 'ipd' ? 'IPD' : 'OPD'}</span>`
    : '';

  const items = labels
    .map((l) => {
      if (isStrip) {
        // Bug fix (readability): the med code (MED-xxxx) and OPD/IPD badge used to sit on
        // their own row next to the title — real info, but not what anyone actually reads at
        // a glance while shelving (the code exists for scanning a damaged label back in by
        // hand; the ward just needs to be visible, not prominent). Moved the code under the
        // QR (small — it's a fallback, not a primary read) and the ward badge onto the bin
        // tag itself (right next to the shelf code it's clarifying), freeing that whole row
        // for the title to use instead — see titleFontSizePt()'s doc comment above.
        return `<div class="strip">
          <div class="bin">
            ${(() => { const t = binTag(l.bin || ''); return `<div class="bincode" style="font-size:${t.pt}pt">${t.html}</div>`; })()}
            ${stripWardBadge(l.ward)}
          </div>
          <div class="qrwrap">
            <div class="qr">${qrSvgMarkup(l.payload, qrPx)}</div>
            <div class="medcode">${escapeHtml(l.id)}</div>
          </div>
          <div class="meta">
            ${(() => {
              // Bug fix (safety): split into a shrinkable/ellipsis-able name span and a dose
              // span that's never allowed to truncate — see splitTitleForDisplay()'s doc
              // comment for why (a name too dense to fit even at the smallest font used to
              // ellipsis-truncate from the end, and the dose is always what's there).
              const { name, dose } = splitTitleForDisplay(l.title);
              const doseHtml = dose ? `<span class="tdose">${escapeHtml(dose)}</span>` : '';
              const fit = titleFontSizePt(l.title);
              return `<div class="title" style="font-size:${fit.pt}pt"><span class="tin" style="${fit.scaleX < 1 ? `transform:scaleX(${fit.scaleX})` : ''}"><span class="tname">${escapeHtml(name)}</span>${doseHtml}</span></div>`;
            })()}
            ${l.tag ? `<div class="tag">${escapeHtml(l.tag)}</div>` : ''}
          </div>
        </div>`;
      }
      return `<div class="lbl">
        <div class="qr">${qrSvgMarkup(l.payload, qrPx)}</div>
        <div class="meta">
          <div class="code">${escapeHtml(l.id)}${wardBadge(l.ward)}</div>
          <div class="title">${escapeHtml(l.title)}</div>
          <div class="sub">${escapeHtml(l.sub)}</div>
          ${l.tag ? `<div class="tag">${escapeHtml(l.tag)}</div>` : ''}
        </div>
      </div>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>${escapeHtml(heading)}</title>
<style>
${printFontCss()}
  @page { size: A4; margin: ${isStrip ? '8.5mm 5mm' : '10mm'}; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; }
  .sheet {
    display: grid;
    ${isStrip
      ? 'grid-template-columns: repeat(2, 100mm); grid-auto-rows: 20mm; gap: 0; justify-content: center;'
      /* minmax(0, 1fr): plain 1fr has an auto minimum, so a column holding a long unbreakable lot code grew wider than its neighbours (live print:
         columns 1–2 about 47 mm, 3–4 about 40 mm, and the lot code — the manual-entry fallback — wrapped in the narrow ones). 3 columns of about 61 mm
         give the whole lot code one line and the name two, instead of 4 squeezed columns where every code broke at its last hyphen. */
      : 'grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3mm; padding: 0 0.3mm;'}
  }

  .lbl { border: 1px solid #999; border-radius: 2mm; padding: 2.5mm; display: flex; gap: 2mm; align-items: center; break-inside: avoid; }
  .lbl .qr { flex: none; width: 16mm; height: 16mm; }
  .lbl .meta { min-width: 0; }
  .code { font-size: 6.5pt; letter-spacing: .05em; color: #666; font-weight: 600; display: flex; align-items: center; gap: 1.2mm; }
  .sub { font-size: 6.5pt; color: #666; margin-top: .5mm; }
  .wardtag { font-size: 5.5pt; font-weight: 800; padding: .3mm 1.4mm; border-radius: 3mm; letter-spacing: .03em; }

  /* Real physical size: 100mm × 20mm, exactly — 2 cols × 14 rows fills an A4 page (28
     labels), so every sheet prints the same known size regardless of how many meds are
     in the run (the last page just has empty grid cells). */
  .strip { width: 100mm; height: 20mm; display: flex; align-items: stretch; border: 0.3mm solid #999; border-radius: 1mm; overflow: hidden; break-inside: avoid; }
  /* Bug fix (readability): bin now stacks the shelf code over its OPD/IPD badge (was a single
     centered line; the badge used to live on the title row instead — see the strip markup
     comment above) so it reads as "shelf J9, IPD side" in one glance without stealing room
     from the name. */
  /* Bug fix: bin code box widened 11.5mm → 12mm (the 0.5mm taken from .qrwrap's right margin
     below, so the strip's total width and the title's available width are unaffected — see
     STRIP_BINCODE_MAX_WIDTH_PX/STRIP_TITLE_MAX_WIDTH_PX derivations above) — a bin code longer
     than the usual 2-3 chars (e.g. a HAD sub-shelf code like "HAD1-1") needs the extra room to
     stay legible at bincodeFontSizePt()'s floor instead of ellipsis-truncating. */
  .strip .bin { flex: none; width: 12mm; background: #f5c518; color: #1a1a1a; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .8mm; text-align: center; padding: 1mm; border-right: 0.3mm solid #d9ac00; }
  .strip .bin .bincode { font-weight: 800; line-height: 1.1; white-space: nowrap; width: 100%; } .strip .bin .bincode span { display: block; width: max-content; margin: 0 auto; }
  .strip .bin .wardtag { font-size: 5pt; padding: .25mm 1.1mm; }
  /* QR trimmed from the old 16.6mm down to 15mm — still comfortably scannable at arm's length
     (well above what a modern phone camera needs even in ordinary shelf lighting) — to make
     real room for the med code line underneath it, which used to sit on the title row instead.
     Right margin trimmed 1.4mm → 0.9mm to give .strip .bin the extra 0.5mm above. */
  .strip .qrwrap { flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; margin: 1mm 0.6mm 1mm 1.2mm; }
  .strip .qrwrap .qr { width: 14mm; height: 14mm; }
  .strip .medcode { font-size: 5.5pt; color: #666; font-weight: 600; letter-spacing: .03em; margin-top: .6mm; }
  .strip .meta { flex: 1; min-width: 0; padding: 0 2mm; display: flex; flex-direction: column; justify-content: center; overflow: hidden; border-left: 0.25mm solid #e5e5e0; }

  .qr svg { width: 100%; height: 100%; }
  .title { font-size: 8pt; font-weight: 700; line-height: 1.2; margin-top: .5mm; }
  /* Drug name + strength is the thing staff actually read at a glance while shelving (name is
     pre-shortened to "generic + strength", packaging detail like "Vial"/"(2 mL.)" trimmed off
     — see shortLabelName()), sized as large as that comfortably fits.
     Bug fix (consistency): must always end in one line — see titleFontSizePt()'s doc comment
     above for why this is now a real canvas-measured fit instead of a step guess, and why a
     wrapped second line (the previous design) is gone.
     Bug fix (safety): a flex row of two spans, not one plain ellipsis-able block — a name too
     dense to fit even at MIN_TITLE_PT needs an ellipsis SOMEWHERE, but it must never be able to
     eat the dose (see splitTitleForDisplay()'s doc comment: this used to print something like
     "150 iu./m…" with the unit cut off). .tname is the only part allowed to shrink/truncate;
     .tdose is a flex-none sibling after it, always rendered in full. */
  /* Real-world request: printed labels read the name+dose as one undifferentiated run of text
     ("Manidipine 20 mg" all one color/weight) — hard to tell at a glance where the drug name
     ends and its strength begins. justify-content: center (new) centers the name+dose group as
     a unit within the row instead of pinning it to the left edge — .tname's flex-grow dropped
     from 1 to 0 so it stops force-filling the row's leftover width, which is what let it sit
     flush left before; flex-shrink stays on (still the one span allowed to ellipsis, per the
     safety fix below), and the row itself is still full-width via .meta's column-stretch, so the
     ellipsis-triggering width constraint is unchanged for a name too dense to fit. */
  /* One line, always (user chose "บรรทัดเดียว + บีบตัวอักษรแคบ"): .tin is the squeezable inline box (transform: scaleX set per label, refined in the
     print popup with the real font's width — see the script at the bottom), centred in the fixed-width .title. */
  .strip .title {
    font-size: 24pt; font-weight: 800; margin-top: 0; line-height: 1.15; color: #14231a;
    display: flex; justify-content: center; white-space: nowrap; overflow: hidden; min-width: 0;
    padding: .32em 0; margin: -.32em 0; /* overflow is cut at the padding edge: without it the box, shorter than a Thai line, took off tone marks and the vowels below */
  }
  /* flex (not text-align) centring: an over-wide .tin overflows equally on both sides, so scaleX around its own centre lands it back in the middle */
  .strip .title .tin { flex: none; display: inline-flex; align-items: baseline; transform-origin: 50% 50%; }
  .strip .title .tname { white-space: nowrap; }
  .strip .title .tdose { flex: none; white-space: nowrap; margin-left: .8mm; color: #245a59; }
  .tag { font-size: 6pt; font-weight: 700; color: #b3261e; margin-top: .5mm; }
  /* Bumped from 8.5pt now that the row it used to share the strip with (med code + ward badge)
     is gone — a HIGH ALERT drug is exactly the case where this line needs to read as loudly
     as the name itself, not smaller than it. Centered to match the now-centered title above it. */
  .strip .tag { font-size: 11pt; margin-top: .8mm; letter-spacing: .02em; text-align: center; }

  @media screen {
    body { background: #eee; padding: 10mm; }
    .sheet { background: #fff; padding: ${isStrip ? '8.5mm 5mm' : '10mm'}; margin: 0 auto; width: 210mm; box-shadow: 0 0 0 1px #ddd; }
  }
</style></head>
<body>
  <div class="sheet">${items}</div>
  <script>
  // Re-fit every strip title with the real (Sarabun) glyph widths: the app's canvas estimate uses whatever font the phone has, which is narrower or
  // wider than the printed one. Same rule as planStripTitle(): full height, squeeze horizontally down to 80 %, then shrink the height.
  function fitTitles() {
    var MAX = ${MAX_TITLE_PT}, MIN = ${MIN_TITLE_PT}, MIN_S = ${MIN_CONDENSE};
    document.querySelectorAll('.strip .title').forEach(function (t) {
      var inner = t.firstElementChild; if (!inner) return;
      t.style.fontSize = MAX + 'pt'; inner.style.transform = 'none';
      var avail = t.clientWidth * 0.97, nat = inner.getBoundingClientRect().width;
      if (!avail || !nat) return;
      var r = nat / avail, s = 1, f = MAX;
      if (r > 1) { if (r <= 1 / MIN_S) s = 1 / r; else { s = MIN_S; f = Math.max(MIN, MAX / (r * MIN_S)); } }
      t.style.fontSize = f + 'pt'; inner.style.transform = s < 1 ? 'scaleX(' + s + ')' : 'none';
    });
    document.querySelectorAll('.strip .bincode').forEach(function (t) {
      t.style.fontSize = '${MAX_BINCODE_PT}pt';
      var w = 0; t.querySelectorAll('span').forEach(function (x) { w = Math.max(w, x.getBoundingClientRect().width); });
      if (w) t.style.fontSize = Math.max(${MIN_BINCODE_PT}, ${MAX_BINCODE_PT} * Math.min(1, t.clientWidth * 0.98 / w)) + 'pt';
    });
  }
  window.onload = function () {
    // The load event does not wait for font files, and printing early uses another typeface; never waits longer than 1.5 s.
    var go = function () { fitTitles(); window.print(); };
    if (window.document && document.fonts && document.fonts.ready) {
      Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go);
    } else { go(); }
  };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export interface SheetSigner { role: string; name: string }
export interface PickListRow {
  bin: string;
  name: string;
  qty: number;
  unit: string;
  // Optional flag line under the drug name — e.g. when the printed qty had to be capped by
  // what substock actually has on hand, so it won't fully bring the shelf up to par even
  // after every row on this sheet is picked. Absent for every existing caller (unset renders
  // nothing extra), so this is additive, not a breaking change to the pick-list layout.
  note?: string | undefined;
  // Real-world request: "ยาที่ต้องเติมหน้างาน แต่ไม่มียาใน substock ก็ให้ขึ้นในใบเติมหน้างาน แต่ให้มี
  // หมายเหตุไว้ว่า substock เป็น 0" — a zero-substock row's note (printTodayReplenishList) is a
  // real supply problem to escalate, not just a heads-up like the ordinary partial-shortfall
  // note above — this prints it in red instead of `.note`'s amber so it doesn't read as the same
  // severity. Optional and additive: unset (every other note) keeps the existing amber style.
  noteCritical?: boolean | undefined;
  /** A line the app has no balance for: balance and quantity are left empty to be written in. */
  hand?: boolean | undefined;
  // Real-world request: the printed sheet already says WHERE a row's qty is headed (`bin`),
  // but gave no clue where to physically go pick it FROM — someone carrying ใบเติมหน้างาน had
  // to separately look up each drug's substock shelf code themselves. Optional and additive:
  // a column for it only appears on sheets whose rows actually set it (see printPickListSheet
  // below), so the cart-based ใบจัดยาเติมชั้น (which never sets this) keeps its current layout.
  pickBin?: string | undefined;
  // Real-world request: "ช่วยเพิ่มว่ายาใน substock ก่อนจะหยิบมีคงเหลือเท่าไร เพื่อเป็นการเช็ค
  // substock ไปในตัว" — the pick-from shelf code alone didn't say whether there's actually
  // enough there; this prints as a small secondary line under `pickBin` (same primary/secondary
  // two-line pattern `boxes`' own qty cell already uses), so checking substock happens for free
  // while reading the sheet, not as a separate step. Optional and additive, same as `pickBin`
  // itself — only meaningful when `pickBin` is also set.
  pickBinQty?: number | undefined;
  // Real-world request: "ใบเติมหน้างานประจำ และใบเบิกจากคลังให้แยกประเภทยากิน ยาฉีดด้วยครับ" — same
  // reasoning as TransferScreen's own on-screen route grouping (walking between the oral shelf
  // and the locked injectable cabinet with one unsorted sheet is real, physical confusion).
  // Optional and additive: when NO row sets this (the cart-based ใบจัดยาเติมชั้น, which doesn't),
  // printPickListSheet renders its original single ungrouped table unchanged.
  route?: RouteType;
  // Real-world request (ใบขอเบิกจากคลังใหญ่): "อยากให้มีรายละเอียดของ par stock แต่ละตัว...และยอด
  // คงเหลือ ณ ปัจจุบันที่ทำใบเบิก" — optional and additive like pickBin/route above: only
  // printWarehouseRequestList/printTodayReplenishList (AppContext.tsx) set `par`/`curBalance`/
  // `boxes`, so ใบจัดยาเติมชั้น (the cart-based sheet) keeps its current layout and column count
  // completely unchanged — see showParCols below.
  //
  // Real-world request (ใบเติมหน้างานประจำวัน): "อาจจะไม่ต้องมี par substock แต่ต้องมี min max ของ
  // ชั้นวางยา...ขอดูทั้ง 3 ค่า (Min, Max, คงเหลือปัจจุบัน) ครบที่สุด แต่ต้องเพิ่มคอลัมน์ใหม่อีก 1
  // คอลัมน์...แต่ปรับให้อ่านง่ายเหมาะสม" — rather than a genuinely new (3rd) column, a string here
  // packs Min/Max into the one existing column as "Min / Max" (curBalance, a plain number as
  // always, carries the 3rd value); printWarehouseRequestList keeps passing a plain number (its
  // own substock par) unchanged — see colLabels.par below for the matching header-text swap.
  par?: number | string;
  /** Substock (or floor, for a noSubstock med) balance at the moment this sheet was printed —
   * the number a reviewer/approver needs to judge "is this request still right" without having
   * to separately look the med up in the app. Repurposed by printTodayReplenishList as the
   * floor's own current balance (paired with `par`'s "Min / Max" string there) — same column,
   * same "the 3rd number this sheet's own Par-equivalent column doesn't fit" role either way. */
  curBalance?: number;
  /** Whole-box count this row's `qty` breaks down to (0/undefined for a med with no real box
   * size — Med.packSize unset — which falls back to the plain qty/unit the other two sheets
   * already show). Printed as the PRIMARY quantity when set, with the exact unit count moved to
   * a secondary detail line underneath — the reverse of `note`'s smaller/secondary treatment. */
  boxes?: number;
  // Real-world request: before this app, ใบเบิกยา (the requisition sent to คลังยาใหญ่) came from
  // a Google Sheet listing each drug's own central-warehouse code — the number warehouse staff
  // actually cross-reference against, not this app's internal `bin`/drug name. Optional and
  // additive, same pattern as pickBin/route/par above — only printWarehouseRequestList
  // (AppContext.tsx) sets this, so the other two pick-list sheets keep their current layout,
  // column count, and width completely unchanged. See Med.whCode's own doc comment (types.ts).
  whCode?: string | undefined;
  /** Requisition only: the strength, in a column of its own as on the hospital's old sheet (`name` is then the bare name). */
  strength?: string | undefined;
  // Real-world request: the original Google-Sheet requisition had a "ยาที่ค้าง" column (how much
  // of LAST round's request still hasn't shown up) — see printWarehouseRequestByCategory's own
  // doc comment (AppContext.tsx) for how this is estimated. Informational only: never added back
  // into `qty`/`boxes` above (today's shortfall calculation already reflects reality — if last
  // round's stock never arrived, today's own balance is still low and today's qty is already
  // sized for that), so this never double-counts. Optional and additive, same pattern as whCode
  // above — only printWarehouseRequestByCategory sets this.
  carryOver?: number | undefined;
  // Real-world request: "การปริ้นใบเบิก ให้ชื่อยาตามลำดับเหมือน gg sheet ให้ครบถ้วน" — the default
  // sort below (by `bin`, shelf location) is correct for the two floor-fill checklists (walking
  // shelf-to-shelf in physical order is the whole point of those), but wrong for
  // printWarehouseRequestByCategory: staff already know this list in the hospital's OWN original
  // Google-Sheet row order, not this app's shelf layout. Optional and additive, same pattern as
  // carryOver/whCode above — only printWarehouseRequestByCategory sets this (from
  // data/warehouseSheetOrder.ts), so the other two callers' bin-sort is completely unaffected.
  order?: number | undefined;
}

/** One row of the optional "ยาขาดชั่วคราว" informational section — see printPickListSheet's
 * `heldRows` param. Not a thing to pick/check off (no qty, no checkbox — see its own table
 * markup), just a heads-up for whoever carries this sheet: these meds are known to be
 * unavailable right now, so don't expect them, and here's why/since when/when they might be
 * back, straight from Med.outOfStockReason/outOfStockSince/outOfStockExpectedReturn. */
export interface HeldRow {
  name: string;
  reason: string;
  since: string;
  expectedReturn?: string | undefined;
}

/**
 * The "Auto Pick-List" for the morning shelf-fill routine — a sorted-by-shelf-position A4
 * sheet someone can carry while walking the substock room, instead of trying to remember (or
 * re-derive on a phone screen) what the app's suggested-fill cart said. Deliberately not a
 * QR/label sheet — this is a checklist to work from and cross off, not something that gets cut
 * up and stuck anywhere.
 *
 * Styled as a formal document (letterhead with the hospital crest, TH Sarabun — the Thai
 * government-mandated official-document typeface, per the 2015 cabinet resolution on font
 * standardization — a full spelled-out date, and a signature block) rather than a plain
 * checklist, so the same sheet also works as the paper record of what left/entered stock —
 * ต้องใช้เป็นเอกสารทางราชการได้ (สำหรับใช้อ้างอิง/แนบสำนวนได้ ไม่ใช่แค่กระดาษกากบาทระหว่างเดิน).
 */
export function printPickListSheet(
  rows: PickListRow[],
  heading: string,
  subheading: string,
  colLabels: { bin: string; qty: string; pickBin?: string; par?: string; curBalance?: string } = { bin: 'ชั้น', qty: 'จำนวนที่ต้องหยิบ', pickBin: 'หยิบจาก (substock)' },
  meta: { printedBy?: string } = {},
  // Bug fix: all three callers (ใบจัดยาเติมชั้น, ใบเติมหน้างานประจำวัน, ใบขอเบิกจากคลังใหญ่) used
  // to share the same hardcoded 3-signature block ("ผู้จัดทำรายการ" / "ผู้ตรวจสอบ / ผู้รับของ" /
  // "ผู้อนุมัติ") — correct for the two floor-fill checklists (someone picks off the substock
  // shelf, someone confirms the shelf now holds it, a supervisor signs off — all done here, same
  // day), but wrong for the warehouse requisition: that document leaves this pharmacy and goes TO
  // the central warehouse, whose own staff release the stock — "ผู้รับของ" reads as if receiving
  // already happened, when this sheet is only the outgoing request. Made overridable per document
  // type instead of a one-size label set that doesn't fit its own use.
  // Real-world request (ใบขอเบิกจากคลังใหญ่): the original Google-Sheet-based requisition had
  // FOUR signature roles (ผู้ขอเบิก/ผู้จ่าย/ผู้อนุมัติ/ผู้รับของ), one more than this sheet's
  // original 3-role default — generalized from a fixed 3-tuple to a plain array so a caller can
  // pass any number of roles; the two existing 3-role callers (ใบจัดยาเติมชั้น,
  // ใบเติมหน้างานประจำวัน) are untouched by this, since an array of length 3 renders identically
  // to the old tuple.
  signoffLabels: string[] = ['ผู้จัดทำรายการ', 'ผู้ตรวจสอบ / ผู้รับของ', 'ผู้อนุมัติ'],
  // Real-world request: "บริษัทยาไม่มาส่ง ล่าช้า เลิกผลิต คลังปิดปลาย/ต้นปีงบประมาณ" — meds flagged
  // isOnStockHold() are already excluded from the main rows above (nothing a requisition does
  // fixes a supply problem — see needsWarehouseRequest()'s own doc comment), but silently
  // dropping them would leave whoever carries this sheet to the central warehouse with no idea
  // those are still outstanding. Optional: only the two replenish/requisition callers pass
  // this; the cart-based ใบจัดยาเติมชั้น doesn't.
  heldRows: HeldRow[] = [],
  // Requisition sheet only: an empty "อนุมัติ" column for the warehouse to write what it actually released (the old sheet had one).
  extra: { approveCol?: boolean; /** the requisition's own signature block: two by two, a dotted line over each printed name, as on the old sheet */ signers?: SheetSigner[]; /** one bold line above the table, for what the reader must not miss */ banner?: string; /** the requisition's month and round */ series?: string } = {},
): boolean {
  // `order` (when any row sets it) sorts first, bin-order as the tie-break for the rest — a row
  // with no `order` (never set, by either of the two bin-sorted callers, or a stray row this
  // one caller somehow didn't assign one to) always sorts AFTER every row that has one, never
  // guessed into the middle of the sheet's own sequence. When NO row sets `order` (the two
  // existing callers), every row compares equal on the first term and this is byte-for-byte the
  // original bin-only sort.
  const sorted = rows.slice().sort((a, b) =>
    (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || binCompare(a.bin, b.bin));
  // Only show the "pick from" column when at least one row actually sets it — the cart-based
  // ใบจัดยาเติมชั้น (printPickList) never does, so it keeps its original layout unchanged.
  const showPickBin = sorted.some((r) => r.pickBin);
  // Only the warehouse-requisition sheet sets these (see PickListRow.par's own doc comment) —
  // the other two pick-list sheets never do, so this stays false for them and their column
  // count/qty-cell layout is completely unaffected.
  const showParCols = sorted.some((r) => r.par !== undefined);
  // Only printWarehouseRequestList sets this (see PickListRow.whCode's own doc comment) — same
  // "additive, optional column" pattern as showPickBin/showParCols above.
  const showWhCode = sorted.some((r) => r.whCode);
  // Only printWarehouseRequestByCategory sets this (see PickListRow.carryOver's own doc
  // comment) — same "additive, optional column" pattern as showWhCode above.
  const showCarryOver = sorted.some((r) => r.carryOver);
  const approveCol = !!extra.approveCol;
  const colCount = 3 + (approveCol ? 1 : 0) + (showPickBin ? 1 : 0) + (showParCols ? 2 : 0) + (showWhCode ? 1 : 0) + (showCarryOver ? 1 : 0) + 2; // ลำดับ, ชั้น, [หยิบจาก], [รหัสคลัง], รายการยา, [Par, คงเหลือ], [ยาที่ค้าง], จำนวน, ✓
  const qtyCell = (r: PickListRow) => r.hand ? '<td class="qty"></td>' : showParCols && r.boxes
    ? `<td class="qty"><span class="qtybox">${r.boxes.toLocaleString('en-US')} กล่อง</span> <span class="qtysub">(${r.qty.toLocaleString('en-US')} ${unitOf(r.unit)})</span></td>`
    // reqUnit also turns "30 dose/กล่อง" round: "44 30 dose" would read as 4,430
    : `<td class="qty">${r.qty.toLocaleString('en-US')} <span class="unit">${unitOf(r.unit)}</span></td>`;
  const noteHtml = (r: PickListRow) => (r.note ? `<div class="note">${escapeHtml(r.note)}</div>` : '');
  /** Long names made of parts ("Ipratropium+Fenoterol") break between the parts, not in the middle of a word. */
  const breakable = (s: string) => escapeHtml(s).replace(/([+/])(?=\S)/g, '$1<wbr>').replace(/(\S)\(/g, '$1<wbr>(');
  // The requisition has its own columns, the ones of the sheet the warehouse has always been sent: code, name, strength, unit, Max.
  const reqRowHtml = (r: PickListRow, i: number) => `<tr>
      <td class="n">${i + 1}</td>
      <td class="whcode">${escapeHtml(r.whCode || '—')}</td>
      <td class="name">${breakable(r.name)}${noteHtml(r)}</td>
      <td class="strength">${breakable(r.strength || '')}</td>
      <td class="unitcol">${escapeHtml(r.unit).replace(/\([^()]*\)/, (x) => `<span class="size">${x}</span>`)}</td>
      <td class="par">${num(r.par)}</td><td class="curbal">${r.hand ? '' : num(r.curBalance)}</td>
      ${showCarryOver ? `<td class="carryover">${r.carryOver ? num(r.carryOver) : r.hand ? '' : '—'}</td>` : ''}
      <td class="qty">${r.hand ? '' : r.boxes ? `<span class="qtybox">${num(r.boxes)} กล่อง</span> <span class="qtysub">(${num(r.qty)})</span>` : num(r.qty)}</td>
      <td class="approve"></td>
      <td class="check">☐</td>
    </tr>`;
  const rowHtml = (r: PickListRow, i: number) => approveCol ? reqRowHtml(r, i) : `<tr>
      <td class="n">${i + 1}</td>
      <td class="bin">${shelf(r.bin)}</td>
      ${showPickBin ? `<td class="pickbin">${escapeHtml(r.pickBin || '—')}${r.pickBinQty != null ? ` <span class="pickbinsub">(${r.pickBinQty.toLocaleString('en-US')})</span>` : ''}</td>` : ''}
      ${showWhCode ? `<td class="whcode">${escapeHtml(r.whCode || '—')}</td>` : ''}
      <td class="name">${drug(r.name, r.unit)}${r.note ? `<div class="note${r.noteCritical ? ' notecrit' : ''}">${r.noteCritical ? '⚠ ' : ''}${escapeHtml(r.note)}</div>` : ''}</td>
      ${showParCols ? `<td class="par">${r.par != null ? (typeof r.par === 'number' ? r.par.toLocaleString('en-US') : escapeHtml(r.par)) : '—'}</td><td class="curbal">${r.curBalance != null ? r.curBalance.toLocaleString('en-US') : '—'}</td>` : ''}
      ${showCarryOver ? `<td class="carryover">${r.carryOver ? r.carryOver.toLocaleString('en-US') : '—'}</td>` : ''}
      ${qtyCell(r)}
      <td class="check">☐</td>
    </tr>`;

  // Real-world request: "ใบเติมหน้างานประจำ และใบเบิกจากคลังให้แยกประเภทยากิน ยาฉีดด้วยครับ" — same
  // grouping TransferScreen's own on-screen list already does: route always wins as the PRIMARY
  // grouping, with each group's rows keeping their existing bin-sort order (Array.prototype.
  // filter over the already bin-sorted `sorted` preserves it — the same stable-partition trick).
  // Row numbering (ลำดับ) stays ONE continuous sequence across every group — this is a physical
  // checklist someone crosses off while walking, and "item 14 of 23" only means something if the
  // numbers don't restart partway through. Only engages when at least one row actually sets
  // `route` — the cart-based ใบจัดยาเติมชั้น never does, so it keeps printing one flat table,
  // completely unchanged, same as before this feature existed.
  const showRouteGroups = sorted.some((r) => r.route);
  let body: string;
  if (showRouteGroups) {
    const routeGroups = ROUTES.map((r) => ({ key: r.id, label: routeGroupLabel(r.id) }));
    const byGroup = routeGroups.map((g) => ({ ...g, rows: sorted.filter((r) => (r.route || 'other') === g.key) }));
    // Same "only show a header when there's more than one group to tell apart" rule
    // TransferScreen's own route grouping uses — a sheet that happens to be all ยาฉีด shouldn't
    // show one redundant header above literally every row on it.
    const nonEmptyGroupCount = byGroup.filter((g) => g.rows.length > 0).length;
    let i = 0;
    body = byGroup.map((g) => {
      if (!g.rows.length) return '';
      const header = nonEmptyGroupCount > 1 ? `<tr class="grouphead"><td colspan="${colCount}">${escapeHtml(plainLabel(g.label))} (${g.rows.length} รายการ)</td></tr>` : '';
      return header + g.rows.map((r) => rowHtml(r, i++)).join('');
    }).join('');
  } else {
    body = sorted.map((r, i) => rowHtml(r, i)).join('');
  }

  const heldBody = heldRows
    .slice().sort((a, b) => a.name.localeCompare(b.name, 'th'))
    .map((r) => `<tr>
      <td class="name">${escapeHtml(r.name)}</td>
      <td>${escapeHtml(r.reason)}</td>
      <td class="heldsince">${escapeHtml(r.since)}</td>
      <td class="heldsince">${escapeHtml(r.expectedReturn || '—')}</td>
    </tr>`)
    .join('');

  // The requisition (.req) is kept to one line per drug: 299 lines are printed twice a month, and wrapped notes and quantities had cost four sheets too many.
  const css = `
  .n { width: 8mm; text-align: center; color: #444; font-size: 9pt; } .bin { width: 16mm; text-align: center; font-weight: 700; } .pickbin { width: 24mm; text-align: center; font-weight: 700; } .pickbinsub { font-size: 8.5pt; font-weight: 400; color: #333; }
  .whcode { width: 16mm; text-align: center; white-space: nowrap; font-size: 9pt; } td.name { font-size: 10.5pt; font-weight: 700; line-height: 1.25; } .par { width: 21mm; text-align: center; white-space: nowrap; } .curbal { width: 14mm; text-align: right; } .carryover { width: 15mm; text-align: right; }
  .qty { width: 37mm; text-align: right; font-weight: 700; } .qtysub { font-size: 8.5pt; font-weight: 400; color: #333; } .qty .qtybox, .qty .qtysub, .qty .unit { display: inline-block; } .check { width: 7mm; text-align: center; font-size: 11pt; } th { text-align: center !important; }
  .note { font-size: 8.5pt; font-weight: 400; color: #333; } .notecrit { color: #a01818; font-weight: 700; } .grouphead { break-after: avoid; } .grouphead td { background: #f3f3f3; font-weight: 700; border-color: #444; }
  .all td { padding: 0.35mm 1.1mm; line-height: 1.2; } .all td.name { font-size: 10pt; line-height: 1.15; } .all .bin { font-size: 9pt; line-height: 1.05; } .all .note { display: inline; margin-left: 0.8mm; }
  .req { table-layout: fixed; } .req th { padding: 1mm 0.4mm; font-size: 8.5pt; white-space: nowrap; } .req td { padding: 0.45mm 0.9mm; line-height: 1.25; } .req td.name { font-size: 10pt; line-height: 1.2; overflow-wrap: anywhere; } .req .note { display: inline; margin-left: 0.8mm; font-size: 8pt; } .req .size { white-space: nowrap; } .req .n { width: 6.2mm; font-size: 8.5pt; padding-left: 0; padding-right: 0; } .req .whcode { width: 13.5mm; font-size: 8.5pt; padding-left: 0; padding-right: 0; } .req td.strength, .req td.unitcol { font-size: 8.5pt; padding-left: 0.8mm; padding-right: 0.4mm; } .req .strength { width: 20mm; overflow-wrap: anywhere; } .req .unitcol { width: 19.5mm; } .req .par, .req .curbal, .req .carryover { width: 12.2mm; text-align: right; } .req td.par, .req td.curbal, .req td.carryover { font-size: 9.5pt; padding-left: 0.3mm; } .req .qty { width: 28.2mm; white-space: nowrap; } .req .qtysub { font-size: 8pt; } .req .approve { width: 11.5mm; } .req .check { width: 5mm; font-size: 9pt; } .req .sg { margin-top: 8mm; gap: 6mm 12mm; line-height: 1.45; }
  .heldsince { width: 27mm; text-align: center; white-space: nowrap; } .held td.name { font-size: 10pt; }`;
  return printDoc({
    title: heading, series: extra.series, sub: subheading, banner: extra.banner, printedBy: meta.printedBy, facts: ['จำนวน ' + sorted.length + ' รายการ'], css,
    signers: extra.signers ?? signoffLabels.map((role) => ({ role })), ...(extra.signers ? { signCols: 2 } : {}),
    body: `<table class="rows${approveCol ? ' req' : ' all'}">
      <thead><tr>${approveCol ? `<th class="n">ที่</th><th class="whcode">รหัสยา</th><th class="name">รายการยา</th><th class="strength">ความแรง</th><th class="unitcol">หน่วย</th><th class="par">Max</th><th class="curbal">คงเหลือ</th>${showCarryOver ? '<th class="carryover">ยาที่ค้าง</th>' : ''}<th class="qty">จำนวนขอเบิก</th><th class="approve">อนุมัติ</th><th class="check">✓</th></tr></thead>` : `<th class="n">ที่</th><th class="bin">${escapeHtml(colLabels.bin)}</th>${showPickBin ? `<th class="pickbin">${escapeHtml(colLabels.pickBin || 'หยิบจาก (substock)')}</th>` : ''}${showWhCode ? `<th class="whcode">รหัสยา</th>` : ''}<th class="name">รายการยา</th>${showParCols ? `<th class="par">${escapeHtml(colLabels.par || 'Par')}</th><th class="curbal">${escapeHtml(colLabels.curBalance || 'คงเหลือ')}</th>` : ''}${showCarryOver ? `<th class="carryover">ยาที่ค้าง</th>` : ''}<th class="qty">${escapeHtml(colLabels.qty)}</th><th class="check">✓</th></tr></thead>`}
      <tbody>${body}</tbody>
    </table>
    ${heldRows.length ? `<h2>ยาขาดชั่วคราว ${heldRows.length} รายการ <span class="s">(ไม่รวมในรายการข้างต้น — ไม่ต้องเบิกจนกว่าจะมีของ)</span></h2>
    <table class="held">
      <thead><tr><th>รายการยา</th><th>เหตุผล</th><th class="heldsince">ขาดตั้งแต่</th><th class="heldsince">คาดว่าจะมีของ</th></tr></thead>
      <tbody>${heldBody}</tbody>
    </table>` : ''}`,
  });
}

export interface ReplenishRow { bin: string; from: string; /** in substock before picking */ fromQty: number; name: string; unit: string; packSize?: number | undefined; min: number; max: number; have: number; qty: number; /** still missing on the shelf after this pick */ short: number; route: RouteType; /** marked as temporarily short: picked in a group of its own */ held?: boolean }
/** ใบเติมหน้างานประจำวัน, and with `cart` the same table for the drugs chosen on screen (ใบจัดยาเติมชั้น). What can be picked now comes first, one line per drug;
 * drugs whose substock is empty and drugs that never have a substock follow as short lists — nothing to pick there, so they are not lines of 0 between the ones to carry. */
export function printReplenishSheet(rows: ReplenishRow[], opts: { printedBy: string; cart?: boolean; /** no substock: below Min, comes from the warehouse */ direct?: ReplenishRow[]; held?: { name: string; reason: string }[] }): boolean {
  const e = escapeHtml, unit = (x: string) => unitOf(x).replace(/\s*\(.*$/, '');
  const byBin = (a: ReplenishRow, b: ReplenishRow) => binCompare(a.bin, b.bin) || a.name.localeCompare(b.name, 'th');
  // Owner's question, Dec 2026: the lines to pick follow the SUBSTOCK shelves, because that is the walk this sheet is carried on; at the ward the drug is already in
  // hand and its line says which shelf. On the live list of 71 drugs: 47 → 29 moves between substock shelves, 59 → 64 on the ward side.
  const byPick = (a: ReplenishRow, b: ReplenishRow) => binCompare(a.from, b.from) || byBin(a, b);
  const pick = rows.filter((r) => r.qty > 0), none = rows.filter((r) => r.qty <= 0).sort(byBin), direct = (opts.direct ?? []).slice().sort(byBin), held = opts.held ?? [];
  const amount = (r: ReplenishRow) => {
    const p = r.packSize && r.packSize > 1 ? r.packSize : 0, boxes = p ? Math.floor(r.qty / p) : 0, rest = p ? r.qty % p : 0;
    return boxes ? `${num(boxes)} กล่อง${rest ? ' + ' + num(rest) : ''} <span class="s">(${num(r.qty)} ${unit(r.unit)})</span>` : `${num(r.qty)} <span class="s">${unit(r.unit)}</span>`;
  };
  const long = (x: string) => (x.length > 7 ? ' long' : '');
  let n = 0;
  const line = (r: ReplenishRow) => `<tr><td class="no">${++n}</td><td class="c${long(r.from)}"><b>${shelf(r.from)}</b> <span class="s">(${num(r.fromQty)})</span></td><td class="c b${long(r.bin)}">${shelf(r.bin)}</td><td class="nm">${drug(r.name, r.unit)}${r.short > 0 ? ` <span class="s nw">ยังขาด ${num(r.short)}</span>` : ''}</td><td class="c nw">${num(r.min)} / ${num(r.max)}</td><td class="r">${num(r.have)}</td><td class="r b nw">${amount(r)}</td><td class="c">☐</td></tr>`;
  const groups = ROUTES.map((g) => ({ label: plainLabel(routeGroupLabel(g.id)), rows: pick.filter((r) => !r.held && r.route === g.id).sort(byPick) })).concat({ label: 'ยาขาดชั่วคราว — substock ยังมีให้เติม', rows: pick.filter((r) => r.held).sort(byPick) }).filter((g) => g.rows.length > 0);
  const table = pick.length ? `<table class="rp"><thead><tr><th class="no">ที่</th><th style="width:24mm">หยิบจาก substock</th><th style="width:20mm">เติมที่ชั้น</th><th>รายการยา</th><th style="width:24mm">Min / Max</th><th style="width:13mm">คงเหลือ</th><th style="width:37mm">จำนวนที่ต้องหยิบ</th><th style="width:6mm">✓</th></tr></thead><tbody>${groups.map((g) => (groups.length > 1 || g.rows[0]!.held ? `<tr class="grp"><td colspan="8">${g.label} (${g.rows.length} รายการ)</td></tr>` : '') + g.rows.map(line).join('')).join('')}</tbody></table>` : '';
  const list = (title: string, rs: ReplenishRow[], red = false) => (rs.length ? `<h2${red ? ' class="red"' : ''}>${title} ${rs.length} รายการ <span class="s">(ท้ายบรรทัด: คงเหลือ / Min)</span></h2><div class="nil">${rs.map((r) => `<div><b${r.bin.length > 7 ? ' class="long"' : ''}>${e(r.bin || '—')}</b><span>${drug(r.name, r.unit)}</span><i>${num(r.have)} / ${num(r.min)}</i></div>`).join('')}</div>` : '');
  const heldList = held.length ? `<h2>ยาขาดชั่วคราว ${held.length} รายการ <span class="s">(substock หมดแล้ว — ไม่ต้องเบิกหรือเติมจนกว่าจะมีของ)</span></h2><div class="nil">${held.map((h) => `<div><span>${e(h.name)}</span><i>${e(h.reason)}</i></div>`).join('')}</div>` : '';
  // A daily slip of the room's own: one line to sign, not a block that takes a page of its own on a full day.
  const sign = `<div class="sl">${['ผู้หยิบยา', 'ผู้เติมชั้น / ตรวจสอบ'].map((x) => `<span>${x} <i></i> วันที่ ....... / ....... / ...........</span>`).join('')}</div>`;
  const facts = opts.cart ? 'จำนวน ' + num(rows.length) + ' รายการ' : 'หยิบ ' + num(pick.length) + ' · ต้องรับจากคลัง ' + num(none.length + direct.length) + ' รายการ';
  return printDoc({
    title: opts.cart ? 'ใบจัดยาเติมชั้น' : 'ใบเติมหน้างานประจำวัน', sub: opts.cart ? 'ตามรายการที่เลือกไว้ในหน้าเติมหน้างาน · เรียงตามชั้น substock' : 'ยาที่บนชั้นต่ำกว่า Min · เรียงตามชั้น substock เพื่อเดินหยิบ แล้วเติมที่ชั้น',
    printedBy: opts.printedBy, facts: [facts],
    css: `
  .rp td { height: 5.8mm; padding: 0.2mm 1mm; line-height: 1.2; } .rp th { padding: 1mm 0.4mm; } .rp .nm { font-size: 10pt; line-height: 1.15; } .rp .long { font-size: 8.5pt; line-height: 1.05; padding-left: 0; padding-right: 0; }
  h2.red { color: #a01818; } .nil { columns: 2; column-gap: 5mm; margin-top: 1mm; font-size: 9pt; line-height: 1.2; } .nil div { display: flex; gap: 2mm; padding: 0.25mm 0; border-bottom: 0.5pt solid #bbb; break-inside: avoid; } .nil b { flex: none; width: 14mm; } .nil b.long { width: auto; min-width: 14mm; font-size: 8pt; white-space: nowrap; } .nil span { flex: 1; font-weight: 600; } .nil i { flex: none; font-style: normal; color: #333; font-size: 8.5pt; } h2 { margin-top: 2.5mm; }
  .sl { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; margin-top: 7mm; font-size: 9.5pt; break-inside: avoid; } .sl span { display: flex; align-items: flex-end; gap: 1.5mm; white-space: nowrap; } .sl i { flex: 1; border-bottom: 1.2pt dotted #111; }`,
    body: table + list('⚠ substock เป็น 0 — ต้องเบิกคลังใหญ่', none, true) + list('ไม่มี substock — รับจากคลังใหญ่ขึ้นชั้นโดยตรง', direct) + heldList + sign,
  });
}

export interface SubstockCardRow {
  ts: number;
  received: number; // 0 when this row is a dispense/scrap line (negative = a cancelled receipt)
  dispensed: number; // 0 when this row is a receive line (negative = a cancelled issue)
  /** signed change from a recount / manual correction — neither a receipt nor an issue; printed in its own "ปรับ" column */
  adjusted?: number | undefined;
  balance: number;
  by: string;
  // Real-world request: "ยังไม่มีรายละเอียดบอกว่าที่บอกเพิ่มหรือลบคือเกิดจากอะไร เช่นตัดยอดเข้า
  // หน้างาน รับยาจากคลังยาเข้า substock คืนยา นับสต็อก" — the on-screen ledger and the CSV export
  // already showed WHY each row's รับ/จ่าย happened (TYPE_META's label, +note — see
  // SubstockCardScreen.tsx), but this printed sheet (🖨, the same "ใบหน้างาน" staff print and
  // keep at the shelf) silently dropped that and only ever showed the bare number.
  typeLabel: string;
  note?: string | undefined;
  // Real-world request: "อยากให้ข้อมูลแต่ละประเภทแถบสีคนละสีเพื่อแยกให้ชัดเจน" — the raw Tx `type`
  // (not just its already-resolved typeLabel string), so this sheet can look up the SAME accent
  // color the on-screen ledger uses for this exact type (TX_TYPE_COLOR_HEX just below — kept as a
  // literal-hex copy of SubstockCardScreen.tsx's TYPE_META colors/styles.css's --tx-* tokens,
  // since a standalone print document opened in its own window can't resolve this app's live CSS
  // custom properties). Optional so a caller that predates this field (none left in this
  // codebase, but kept defensive) still prints with no accent bar rather than crashing.
  type?: string | undefined;
}

// Literal-hex mirror of styles.css's --tx-receive/--tx-reconcile/--tx-return/--tx-loss (+ the
// reused var(--green)/var(--amber)/var(--muted) light-mode values) — see that file's own comment
// on why a print document needs its own hardcoded copy instead of var(). Keep these two in sync
// by hand if either changes; a drift here only means the printed sheet's colors fall slightly out
// of step with the live app's, never a functional break (the type label text is always correct
// either way).
const TX_TYPE_COLOR_HEX: Record<string, string> = {
  receive_from_central: '#1c64c7',
  transfer_to_floor: '#007371',
  expired: '#92400e',
  count: '#b8710f',
  reconcile_hosxp: '#1e3a5f',
  adjust: '#b8710f',
  return: '#0891b2',
  damaged: '#92400e',
  ward_move_in: '#6b7269',
  ward_move_out: '#6b7269',
};

/**
 * Digital replacement for the hand-written "บัตรคุมสต็อกยา" (yellow stock card) — same
 * วันที่/รับ/จ่าย/คงเหลือ columns staff already read this off of, generated from real
 * transaction history instead of copied by hand onto a card that can go missing, get a
 * pen-run smudge, or just fall behind because nobody got around to writing today's line yet.
 */
export function printSubstockCardSheet(
  // parLabel/heading let a noSubstock med (injectables/liquids — see usesSubstock() in
  // selectors.ts) print the SAME sheet shape against its floor par instead of substock par,
  // for a drug whose floor plays substock's role (see fetchFloorLedger in AppContext.tsx) —
  // both default to the original substock wording so every existing call site is unaffected.
  med: { code: string; name: string; parSub: number; unit: string; ward?: 'opd' | 'ipd'; parLabel?: string; heading?: string; packSize?: number | undefined },
  rows: SubstockCardRow[],
  fyLabel?: number | 'all',
  // Real-world request: this used to be a flat row-by-row table with nothing to tie the
  // numbers together — no running total, no starting point, and no way to check the printed
  // history against the actual shelf without opening the app. `totals` mirrors the on-screen
  // summary tiles, `openingBalance` (received − dispensed subtracted back out of the first
  // row) gives the ledger a starting point the way a real ยอดยกมา line does, and `liveBalance`
  // — when it disagrees with the ledger's own last balance — lets the sheet say so itself
  // instead of only the on-screen mismatch banner knowing.
  // Bug fix (accountability/consistency): every other official sheet in this file
  // (printPickListSheet/printExecutiveSummarySheet/printKpiReportSheet) names who printed it —
  // this one, the actual replacement for the hand-written stock card someone can be asked to
  // produce for an audit, never did. Optional so every existing call site (no meta.printedBy
  // passed) still prints exactly as before, just showing "—" where the name would go.
  meta: { totals?: { received: number; dispensed: number } | undefined; openingBalance?: number | undefined; liveBalance?: number | undefined; printedBy?: string | undefined } = {},
): boolean {
  const now = new Date();
  const small = (x: string) => ` <span class="s">${escapeHtml(x)}</span>`;
  // Defaults to today's fiscal year (the original single-year behavior), but the substock
  // card screen now lets someone view/print a past year or "ทุกปี" pooled together — the
  // printed band has to say which one, or a sheet for last year's history would misleadingly
  // print with this year's fiscal-year number on it.
  const fy = fyLabel === undefined ? String(fiscalYear(now.getTime()) % 100)
    : fyLabel === 'all' ? 'ทั้งหมด'
    : String(fyLabel % 100);
  // Bug fix (real-world request): a running balance can go negative when the ledger's history
  // doesn't cover every unit ever on the shelf (e.g. opening stock from before this app tracked
  // substock) — SubstockCardScreen already flags that on screen (the "ยอดจากประวัติธุรกรรม...
  // ไม่ตรงกับยอดจริง" banner), but the printed sheet used to show the same negative number with
  // nothing explaining it. Someone reading only the paper (not the screen) had no way to know
  // it wasn't an app bug. Flag each negative row in red-on-tint and add a footnote once, rather
  // than repeating the explanation on every row.
  const hasNegative = rows.some((r) => r.balance < 0);
  // ยอดยกมา — a real paper stock card always opens with a starting balance before its first
  // ruled entry; this table used to jump straight into "balance AFTER the first transaction"
  // with no way to tell where it started from. Rendered as its own muted, non-numbered row
  // (not row #1) so it reads as context, not as an actual transaction that happened.
  // a recount / correction gets its own column (only when this sheet has any), so รับ and จ่าย hold only real receipts and issues
  const hasAdj = rows.some((r) => r.adjusted);
  const openingRow = meta.openingBalance !== undefined ? `<tr class="open"><td class="no"></td><td class="c">ยอดยกมา</td><td></td><td></td><td></td>${hasAdj ? '<td></td>' : ''}<td class="r b">${num(meta.openingBalance)}</td><td></td></tr>` : '';
  // Real-world request: "ในส่วนบัตรสต็อคหรือบัตรหน้างาน เขียนรูปแบบนี้ด้วยเพื่อให้ง่ายต่อการมอง
  // ข้อมูล" — the printed card's รับ/จ่าย/คงเหลือ columns get the same "1x60" box breakdown
  // already shown on screen (SubstockCardScreen) and in the cart (TransferScreen), via the same
  // boxBreakdownLabel() helper. `?.includes('x')` skips the sub-line for a sub-one-box remainder
  // (nothing useful to add under a number that's already shown in full).
  const boxSub = (qty: number): string => {
    const label = med.packSize ? boxBreakdownLabel({ packSize: med.packSize, unit: med.unit }, qty, true) : undefined;
    return label?.includes('x') ? small('(' + label + ')') : '';
  };
  const body = openingRow + rows
    .map((r, i) => {
      // Real-world request: "อยากให้ข้อมูลแต่ละประเภทแถบสีคนละสีเพื่อแยกให้ชัดเจน" — same left
      // accent bar the on-screen ledger gives this exact type (TYPE_META, SubstockCardScreen.tsx),
      // via TX_TYPE_COLOR_HEX's literal-hex mirror of those colors.
      const accent = (r.type && TX_TYPE_COLOR_HEX[r.type]) || '#c7cbc3';
      return `<tr>
      <td class="no">${i + 1}</td>
      <td class="c nw">${escapeHtml(new Date(r.ts).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Asia/Bangkok' }))}</td>
      <td style="border-left:3pt solid ${accent}">${escapeHtml(r.typeLabel)}${r.note ? small('— ' + r.note) : ''}</td>
      <td class="r b">${r.received ? num(r.received) : ''}</td>
      <td class="r b">${r.dispensed ? num(r.dispensed) : ''}</td>
      ${hasAdj ? `<td class="r b">${r.adjusted ? (r.adjusted > 0 ? '+' : '') + num(r.adjusted) : ''}</td>` : ''}
      <td class="r b${r.balance < 0 ? ' red' : ''}">${num(r.balance)}${r.balance < 0 ? ' *' : ''}${boxSub(Math.abs(r.balance))}</td>
      <td class="s c">${escapeHtml(r.by)}</td>
    </tr>`;
    })
    .join('');

  // The hand-written card's shape: what the drug is in ruled boxes on top, then one ruled line per movement. The balance alone carries the count of boxes.
  const lastBal = rows.length ? rows[rows.length - 1]!.balance : (meta.openingBalance ?? 0);
  const off = meta.liveBalance !== undefined && lastBal !== meta.liveBalance;
  const u = ' ' + escapeHtml(med.unit);
  const sums = [
    ...(meta.totals ? [['รับเข้ารวม', num(meta.totals.received) + u], ['เติมหน้างานรวม', num(meta.totals.dispensed) + u]] : []),
    ...(meta.liveBalance !== undefined ? [['คงเหลือตามประวัติ', num(lastBal) + u], ['คงเหลือจริงขณะพิมพ์', num(meta.liveBalance) + u]] : []),
  ];
  return printDoc({
    title: med.heading || 'บัตรคุมสต็อกยา (Substock)', printedBy: meta.printedBy, facts: ['ปีงบประมาณ ' + fy + ' · ห้องยา ' + (med.ward === 'ipd' ? 'IPD' : 'OPD')],
    css: `
  .id td { padding: 1.2mm 2mm; } .id th { width: 21mm; text-align: left; } .open td { background: #f3f3f3; font-style: italic; } .sum { break-inside: avoid; } .sum td { font-size: 11pt; font-weight: 700; text-align: center; padding: 1.2mm; }`,
    body: `<table class="id"><tr><th>ชื่อยา</th><td class="nm" colspan="5">${escapeHtml(med.name)}</td></tr><tr><th>รหัสยา</th><td>${escapeHtml(med.code)}</td><th>หน่วยนับ</th><td>${escapeHtml(med.unit)}</td><th>${escapeHtml(med.parLabel || 'par substock')}</th><td>${num(med.parSub)}</td></tr></table>
    <table>
      <thead><tr><th class="no">ที่</th><th style="width:18mm">วันที่</th><th>รายการ</th><th style="width:13mm">รับ</th><th style="width:13mm">จ่าย</th>${hasAdj ? '<th style="width:12mm">ปรับ (นับ)</th>' : ''}<th style="width:35mm">คงเหลือ</th><th style="width:25mm">ผู้บันทึก</th></tr></thead>
      <tbody>${body}${rows.length === 0 ? `<tr><td colspan="${hasAdj ? 8 : 7}" class="c" style="padding:8mm">ยังไม่มีประวัติการเคลื่อนไหว</td></tr>` : ''}</tbody>
    </table>
    ${sums.length ? `<table class="sum"><thead><tr>${sums.map(([k]) => `<th>${k}</th>`).join('')}</tr></thead><tbody><tr>${sums.map(([, v]) => `<td>${v}</td>`).join('')}</tr></tbody></table>` : ''}
    ${off ? '<p class="s"><b class="red">หมายเหตุ</b> ยอดตามประวัติกับยอดจริงไม่ตรงกัน โปรดตรวจนับหรือดูรายละเอียดในระบบ</p>' : ''}
    ${hasNegative ? '<p class="s"><b class="red">*</b> ยอดติดลบ เพราะคำนวณจากประวัติในระบบเท่านั้น และอาจมีของที่มีอยู่ก่อนเริ่มใช้ระบบ</p>' : ''}`,
  });
}

/** A row of headline figures: one ruled box each, the figure first. */
const STATS_CSS = `
  .stats { table-layout: fixed; } .stats td { padding: 1.8mm 2mm; text-align: center; vertical-align: top; font-size: 9pt; line-height: 1.35; } .stats td > b { display: block; font-size: 14pt; line-height: 1.3; } .stats .s { display: block; }`;

export interface ExecSummaryStat { label: string; value: string; note?: string; tone?: 'red' | 'amber' | 'green' | 'ink' }
export interface ExecSummaryRow { name: string; unit: string; a: string; b: string }

/**
 * Real-world request: "Dashboard สรุปภาพรวมสำหรับผู้บริหาร/หัวหน้าเภสัชกรรม" — a one-page
 * printable summary meant for a PTC (Pharmacy and Therapeutics Committee) meeting or a
 * pharmacy-head's desk, not for someone operating the app day to day. Headline numbers first
 * (the things a committee agenda actually opens with), then the two "what to look at" lists —
 * highest-value holdings and fastest movers — a reader can scan in under a minute instead of
 * having to open the app and piece the same picture together from four separate report tabs.
 */
export function printExecutiveSummarySheet(
  stats: ExecSummaryStat[],
  topValue: ExecSummaryRow[],
  topUsage: ExecSummaryRow[],
  meta: { printedBy?: string; periodLabel: string } = { periodLabel: '' },
): boolean {
  const toneClass = (x?: string) => (x === 'red' ? ' red' : '');
  // Two lists side by side: the whole paper is one page, which is what a committee agenda carries.
  const list = (title: string, rows: ExecSummaryRow[], aLabel: string, bLabel: string) => `<div><h2>${title}</h2><table>
    <thead><tr><th class="no">ที่</th><th>รายการยา</th><th style="width:21mm">${escapeHtml(aLabel)}</th><th style="width:16mm">${escapeHtml(bLabel)}</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td class="no">${i + 1}</td><td class="nm" style="font-size:9.5pt">${drug(r.name, r.unit)}</td><td class="r">${escapeHtml(r.a)} <span class="s">${unitOf(r.unit).replace(/\s*\(.*$/, '')}</span></td><td class="r b">${escapeHtml(r.b)}</td></tr>`).join('')}</tbody></table></div>`;
  return printDoc({
    title: 'ภาพรวมคลังยาสำหรับผู้บริหาร', sub: meta.periodLabel + ' · ประกอบการประชุมคณะกรรมการเภสัชกรรมและการบำบัด (PTC) หรือการรายงานผู้บริหาร', printedBy: meta.printedBy,
    css: STATS_CSS + `
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; align-items: start; }`,
    body: `<table class="stats"><tr>${stats.map((x) => `<td><b class="${toneClass(x.tone)}">${escapeHtml(x.value)}</b>${escapeHtml(x.label)}${x.note ? `<span class="s">${escapeHtml(x.note)}</span>` : ''}</td>`).join('')}</tr></table>
    <div class="two">${list('มูลค่าคงคลังสูงสุด 10 อันดับ', topValue, 'คงเหลือ', 'มูลค่า (บาท)')}${list('ยาที่จ่ายมากที่สุด 10 อันดับ', topUsage, 'จ่าย 30 วัน', 'พอใช้ (วัน)')}</div>`,
    signers: [{ role: 'ผู้จัดทำรายงาน' }, { role: 'หัวหน้ากลุ่มงาน / ผู้รับรอง' }],
  });
}

/**
 * A minimal, dependency-free SVG line chart — this app has no charting library, and pulling
 * one in just for a single printed report isn't worth the weight (see usageImport.ts's own
 * note on why `xlsx`, a much smaller ask, is already lazy-loaded). Plain inline SVG prints
 * crisply at any resolution (unlike a canvas snapshot) and needs nothing from the page's own
 * script to render, which matters here since this is a NEW popup window's static HTML string,
 * same as every other sheet in this file.
 */
function trendChartSvg(rows: { label: string; value: number }[], color: string, valueFmt: (n: number) => string): string {
  const width = 330, height = 118, padL = 42, padR = 10, padT = 8, padB = 18;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  if (!rows.length) return '<div style="padding:20px;text-align:center;color:#8a9490;font-size:10.5pt">ไม่มีข้อมูลในช่วงที่เลือก</div>';
  const values = rows.map((r) => r.value);
  // Gridlines on whole, round figures: quarters of the peak used to be rounded for the label only, so a line drawn at 2.5 said "3".
  const top = Math.max(...values, 0), low = Math.min(...values, 0);
  const raw = Math.max(1, (top - low) / 4), mag = 10 ** Math.floor(Math.log10(raw));
  const gridStep = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const min = Math.floor(low / gridStep) * gridStep, max = Math.max(min + gridStep, Math.ceil(top / gridStep) * gridStep);
  const range = max - min;
  const x = (i: number) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - ((v - min) / range) * plotH;
  const pathD = rows.map((r, i) => (i === 0 ? 'M' : 'L') + ' ' + x(i).toFixed(1) + ' ' + y(r.value).toFixed(1)).join(' ');
  const dots = rows.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(r.value).toFixed(1)}" r="1.3" fill="${color}"/>`).join('');
  const gridN = Math.round(range / gridStep);
  let grid = '', yLabels = '';
  for (let g = 0; g <= gridN; g++) {
    const v = min + gridStep * g;
    const gy = y(v);
    grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="#ccc" stroke-width="0.6"/>`;
    yLabels += `<text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" font-size="7.5" fill="#222" text-anchor="end" font-family="Sarabun, sans-serif">${escapeHtml(valueFmt(Math.round(v)))}</text>`;
  }
  // Sparse x labels (at most ~7) — a full 90-day range printed with every date would be
  // unreadable; the underlying data table below the chart still carries every single day.
  const maxXLabels = 6;
  const step = Math.max(1, Math.ceil(rows.length / maxXLabels));
  let xLabels = '';
  rows.forEach((r, i) => {
    if ((i % step === 0 && rows.length - 1 - i >= step / 2) || i === rows.length - 1) {
      xLabels += `<text x="${x(i).toFixed(1)}" y="${height - 6}" font-size="7.5" fill="#222" text-anchor="middle" font-family="Sarabun, sans-serif">${escapeHtml(r.label)}</text>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block;width:100%;height:auto">
    ${grid}<path d="${pathD}" fill="none" stroke="${color}" stroke-width="1.2"/>${dots}${yLabels}${xLabels}
  </svg>`;
}

/**
 * Formal printed version of the "📅 ตัวชี้วัดย้อนหลัง" report tab — same letterhead/Sarabun/teal
 * treatment as every other official sheet in this file (printPickListSheet/
 * printExecutiveSummarySheet), for a pharmacy head/PTC reader who wants the trend as a real
 * document to file or hand up the chain, not just a screen they have to open the app for.
 * Takes the already-fetched range (see fetchDailyMetrics in AppContext.tsx) rather than
 * querying anything itself — this file has no Firestore access of its own, by design (every
 * other sheet here works the same way).
 */
export function printKpiReportSheet(rows: DailyMetrics[], meta: { fromDate: string; toDate: string; printedBy?: string } = { fromDate: '', toDate: '' }): boolean {
  const day = (iso: string) => thDate(Date.parse(iso + 'T12:00:00+07:00'));
  const sum = (f: (r: DailyMetrics) => number) => rows.reduce((s, r) => s + f(r), 0);
  const last = rows[rows.length - 1], empty = last ? emptyShelves(last) : null;
  const short = (d: string) => Number(d.slice(8)) + '/' + Number(d.slice(5, 7)); // "2026-09-22" -> "22/9", plenty for a chart axis
  const stats: { label: string; value: string; note?: string | undefined; tone?: string | undefined }[] = [
    { label: 'มูลค่าคงคลังล่าสุด', value: last ? Math.round(last.totalStockValue).toLocaleString('en-US') + ' บาท' : '—', note: last ? 'ณ ' + day(last.date) : undefined },
    // Bug fix (KPI clarity): same fix as ReportScreen's on-screen tiles — this sums a raw qty
    // across the entire active formulary (tablets + ml + vials + ... all in one number), unlike
    // every other tile here which uses one real, consistent unit. Labeled explicitly so this
    // printed official sheet doesn't read as a real single-unit total.
    { label: 'รับเข้ารวมช่วงนี้ (คละหน่วย)', value: sum((r) => r.receivedQty).toLocaleString('en-US'), note: sum((r) => r.receivedCount).toLocaleString('en-US') + ' ครั้ง' },
    { label: 'จ่ายจริงรวม (HOSxP, คละหน่วย)', value: sum((r) => r.dispensedQty).toLocaleString('en-US') },
    { label: 'par ผิดพลาดล่าสุด', value: last ? last.parErrorCount.toLocaleString('en-US') + ' รายการ' : '—', tone: last && last.parErrorCount > 0 ? '#b3261e' : '#175554' },
    {
      label: 'ยาที่ชั้นหมดจริงล่าสุด',
      value: empty != null && last!.usedMedCount > 0 ? ((empty / last!.usedMedCount) * 100).toFixed(1) + '%' : '—',
      note: !last ? undefined : empty == null ? 'ยอดในแอปเป็น 0 ' + last.stockoutCount + ' รายการ (ยังไม่แยกยอดที่ไม่ตรง)' : empty + '/' + last.usedMedCount + ' รายการ' + (last.stockoutUnsure ? ' · ยอดในแอปเป็น 0 แต่ยังจ่ายได้ ' + last.stockoutUnsure : ''),
      tone: empty ? '#b3261e' : '#175554',
    },
    ...(last && last.shelfWrongCount != null && last.usedMedCount > 0 ? [{ label: 'ยอดบนชั้นตรงกับการจ่ายล่าสุด', value: Math.round((1 - last.shelfWrongCount / last.usedMedCount) * 100) + '%', note: 'ไม่ตรง ' + last.shelfWrongCount + ' จาก ' + last.usedMedCount + ' ตัวที่ใช้' }] : []),
    {
      label: 'เวลารอเบิกยาเฉลี่ย',
      value: (() => {
        const totalApproved = sum((r) => r.receiveApprovedCount);
        if (!totalApproved) return '—';
        const totalHours = rows.reduce((s, r) => s + (r.receiveLeadTimeAvgHours ?? 0) * r.receiveApprovedCount, 0);
        return (totalHours / totalApproved).toFixed(1) + ' ชม.';
      })(),
    },
    // `?? 0`: damagedLossValue/expiredLossValue are optional (see types.ts) — a dailyMetrics
    // doc written before this field existed has neither, same reasoning as ReportScreen's
    // on-screen kpiDamagedLossSum/kpiExpiredLossSum.
    (() => {
      const damaged = sum((r) => r.damagedLossValue ?? 0);
      const expired = sum((r) => r.expiredLossValue ?? 0);
      return {
        label: 'มูลค่าเสีย/หมดอายุที่ตัดจริงช่วงนี้',
        value: Math.round(damaged + expired).toLocaleString('en-US') + ' บาท',
        note: 'ของเสีย ' + Math.round(damaged).toLocaleString('en-US') + ' · หมดอายุ ' + Math.round(expired).toLocaleString('en-US'),
        tone: damaged + expired > 0 ? '#a15c00' : '#175554',
      };
    })(),
  ];
  const cell = (x: (typeof stats)[number]) => `<td><b${x.tone === '#b3261e' ? ' class="red"' : ''}>${escapeHtml(x.value)}</b>${escapeHtml(x.label)}${x.note ? `<span class="s">${escapeHtml(x.note)}</span>` : ''}</td>`;
  const lines: string[] = [];
  for (let i = 0; i < stats.length; i += 4) lines.push('<tr>' + Array.from({ length: 4 }, (_, k) => (stats[i + k] ? cell(stats[i + k]!) : '<td></td>')).join('') + '</tr>');
  const fmt = (n: number) => n.toLocaleString('en-US');
  const chart = (title: string, f: (r: DailyMetrics) => number) => `<div class="box"><b>${title}</b>${trendChartSvg(rows.map((r) => ({ label: short(r.date), value: f(r) })), '#111', fmt)}</div>`;
  const dayTable = (rs: DailyMetrics[]) => `<table class="daily">
      <thead><tr><th>วันที่</th><th>มูลค่า (บาท)</th><th>รับเข้า</th><th>จ่ายจริง</th><th>par ผิด</th><th>ชั้นเป็น 0</th><th>ผู้ใช้</th></tr></thead>
      <tbody>${rs.map((r) => `<tr><td class="nw">${escapeHtml(day(r.date))}</td><td>${num(Math.round(r.totalStockValue))}</td><td>${num(r.receivedQty)}</td><td>${num(r.dispensedQty)}</td><td${r.parErrorCount > 0 ? ' class="red"' : ''}>${num(r.parErrorCount)}</td><td>${num(r.stockoutCount)}</td><td>${num(r.activeUserCount)}</td></tr>`).join('')}</tbody>
    </table>`;
  // Up to a month stands in two halves side by side, so the usual report is one page instead of a second one with three lines on it.
  const half = Math.ceil(rows.length / 2);
  const daily = rows.length > 8 && rows.length <= 31 ? `<div class="two">${dayTable(rows.slice(0, half))}${dayTable(rows.slice(half))}</div>` : dayTable(rows);
  return printDoc({
    title: 'รายงานตัวชี้วัดคลังยา', sub: 'ช่วงวันที่ ' + (meta.fromDate ? day(meta.fromDate) : '—') + ' ถึง ' + (meta.toDate ? day(meta.toDate) : '—') + ' (' + rows.length + ' วัน)', printedBy: meta.printedBy,
    css: STATS_CSS + `
  .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin-top: 3mm; } .box { border: 0.5pt solid #777; padding: 1.5mm 2mm; break-inside: avoid; font-size: 9.5pt; }
  .daily td { text-align: right; padding: 0.55mm 1.6mm; } .daily td:first-child { text-align: center; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; align-items: start; margin-top: 1mm; } .two table { margin: 0; font-size: 9pt; } .two th { font-size: 8pt; padding: 0.8mm 0.5mm; white-space: nowrap; } .two td { padding: 0.4mm 1mm; }`,
    body: `<table class="stats">${lines.join('')}</table>
    <div class="charts">${chart('มูลค่าคงคลัง (บาท)', (r) => r.totalStockValue)}${chart('ยอดจ่ายรายวันตาม HOSxP (คละหน่วย)', (r) => r.dispensedQty)}${chart('par ผิดพลาด (รายการ)', (r) => r.parErrorCount)}${chart('ยอดหน้างานในแอปเป็น 0 (รายการ)', (r) => r.stockoutCount)}</div>
    <h2>ข้อมูลรายวัน</h2>
    ${daily}`,
    signers: [{ role: 'ผู้จัดทำรายงาน' }, { role: 'หัวหน้ากลุ่มงาน / ผู้รับรอง' }],
  });
}

export interface ChaseRow { code?: string | undefined; name: string; unit: string; asked: number; received: number; owed: number; left: number; date: string }
/** "ใบตามของ": what the central warehouse still owes from the printed requisitions, in the requisition's own order, with room for its answer. */
export function printDeliveryChase(rows: ChaseRow[], meta: { printedBy: string }): boolean {
  const e = escapeHtml;
  return printDoc({
    title: 'ใบติดตามยาค้างส่งจากคลังใหญ่', sub: 'รายการที่ขอเบิกแล้วยังไม่ได้รับครบ — ขอให้คลังระบุกำหนดส่ง หรือแจ้งว่าไม่มีของ', printedBy: meta.printedBy, facts: ['ค้าง ' + rows.length + ' รายการ'],
    body: `<table><thead><tr><th class="no">ที่</th><th style="width:16mm">รหัสยา</th><th>รายการยา</th><th style="width:17mm">วันที่ขอ</th><th style="width:13mm">ขอ</th><th style="width:13mm">ได้แล้ว</th><th style="width:24mm">ค้าง</th><th style="width:14mm">คงเหลือ</th><th style="width:34mm">คลังตอบ / กำหนดส่ง</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="no">${i + 1}</td><td class="c nw">${e(r.code || '—')}</td><td class="nm">${drug(r.name, r.unit)}</td><td class="c nw s">${e(r.date)}</td><td class="r">${num(r.asked)}</td><td class="r">${num(r.received)}</td><td class="r nw"><b>${num(r.owed)}</b> <span class="s">${unitOf(r.unit).replace(/\s*\(.*$/, '')}</span></td><td class="r">${num(r.left)}</td><td></td></tr>`).join('')}</tbody></table>`,
    signers: [{ role: 'ผู้ติดตาม (ห้องยา)' }, { role: 'เจ้าหน้าที่คลังยา' }],
  });
}

export interface UnacceptedRow { code?: string | undefined; name: string; unit: string; got: number; left: number; stock: number; slip: string; lender?: string | undefined; date: string; days: number }
/** `loan`: what other hospitals lent and we still have to hand back. Otherwise: drugs in use that have not passed the warehouse's acceptance, for the warehouse to work through: which slip, how many, how long. */
export function printUnaccepted(rows: UnacceptedRow[], meta: { printedBy: string; loan?: boolean }): boolean {
  const loan = !!meta.loan, e = escapeHtml, drugs = new Set(rows.map((r) => r.name)).size;
  return printDoc({
    title: loan ? 'รายการยายืมจากโรงพยาบาลอื่น' : 'รายการยารอตรวจรับ', sub: loan ? 'ยาที่ยืมมาใช้และยังไม่ได้ส่งคืน' : 'ยาที่รับเข้าคลังย่อยแล้วแต่ยังไม่ผ่านการตรวจรับ (จ่ายก่อนตรวจรับ) — ขอให้คลังออกใบเบิก หรือแจ้งสถานะการตรวจรับ', printedBy: meta.printedBy, facts: [drugs + ' ตัว · ' + rows.length + ' รายการ', (loan ? 'ยืมนานสุด ' : 'รอนานสุด ') + num(Math.max(0, ...rows.map((r) => r.days))) + ' วัน'],
    body: `<table><thead><tr><th class="no">ที่</th><th style="width:16mm">รหัสยา</th><th>รายการยา</th><th style="width:33mm">${loan ? 'ยืมจาก' : 'เลขที่ใบ'}</th><th style="width:17mm">${loan ? 'วันที่ยืม' : 'วันที่รับ'}</th><th style="width:9mm">${loan ? 'ยืม' : 'รอ'} (วัน)</th><th style="width:26mm">${loan ? 'ยังไม่คืน' : 'ยังไม่ตรวจรับ'}</th><th style="width:27mm">${loan ? 'วันที่คืน / ผู้รับคืน' : 'คลังตอบ / เลขที่ใบจริง'}</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="no">${i + 1}</td><td class="c nw">${e(r.code ?? '—')}</td><td class="nm">${drug(r.name, r.unit)}</td><td class="c s${r.slip && !loan ? ' nw' : ''}">${e(loan ? [r.lender, r.slip && 'ใบ ' + r.slip].filter(Boolean).join(' · ') : r.slip || 'ไม่มีเลขที่ใบ')}</td><td class="c nw s">${e(r.date)}</td><td class="c">${num(r.days)}</td><td class="r nw"><b>${num(r.left)}</b> <span class="s">${unitOf(r.unit).replace(/\s*\(.*$/, '')}</span>${r.got > r.left ? `<div class="s">จากที่รับ ${num(r.got)}</div>` : ''}</td><td></td></tr>`).join('')}</tbody></table>`,
    signers: [{ role: loan ? 'ผู้จัดทำ (ห้องยา)' : 'ผู้รับยา (ห้องยา)' }, { role: loan ? 'หัวหน้ากลุ่มงานเภสัชกรรม' : 'เจ้าหน้าที่คลังยา' }],
  });
}

export interface CountSheetRow { bin: string; name: string; unit: string; packSize?: number | undefined; note?: string | undefined }
/** ใบเดินนับ: the drugs to count, in shelf order, with empty boxes to write in. The app's own number is left out on purpose — someone who sees "30" tends
 * to find 30 — and the sheet says so. */
export function printCountSheet(rows: CountSheetRow[], meta: { place: string; printedBy: string }): boolean {
  const e = escapeHtml;
  const sorted = rows.slice().sort((a, b) => binCompare(a.bin, b.bin) || a.name.localeCompare(b.name, 'th'));
  const body = sorted.map((r, i) => {
    const boxed = !!r.packSize && r.packSize > 1;
    return `<tr><td class="no">${i + 1}</td><td class="c b">${shelf(r.bin)}</td><td class="nm">${drug(r.name, r.unit)}${r.note ? `<div class="s">${e(r.note)}</div>` : ''}</td><td class="c">${boxed ? num(r.packSize!) : '—'}</td><td class="w${boxed ? '' : ' x'}"></td><td class="w"></td><td class="w"></td><td class="c s">${unitOf(r.unit)}</td></tr>`;
  }).join('');
  return printDoc({
    title: 'ใบเดินนับสต็อก — ' + meta.place, sub: 'ไม่แสดงยอดในระบบ เพื่อให้นับจากของจริง · นับแล้วกรอกที่หน้า “นับสต็อก” ภายในวันเดียวกัน', printedBy: meta.printedBy, facts: [sorted.length + ' รายการ เรียงตามชั้น'],
    css: `
  td { height: 8.6mm; padding-top: 0.3mm; padding-bottom: 0.3mm; } .w { width: 19mm; } .x { background: repeating-linear-gradient(135deg, #fff 0 4px, #ccc 4px 5px); }`,
    body: `<table><thead><tr><th class="no">ที่</th><th style="width:19mm">ชั้น</th><th>รายการยา</th><th style="width:14mm">กล่องละ</th><th class="w">กล่อง</th><th class="w">เศษ</th><th class="w">รวม</th><th style="width:20mm">หน่วย</th></tr></thead><tbody>${body}</tbody></table>`,
    signers: [{ role: 'ผู้นับ' }, { role: 'ผู้กรอกในระบบ' }],
  });
}

export interface ReqCheckRow { bin: string; name: string; unit: string; packSize?: number | undefined; code: string; /** null: the app does not keep this drug */ qty: number | null; shelf: boolean; counted: boolean }
/** ใบตรวจนับก่อนเบิก: one requisition category in the order the shelves are walked — the substock room, then the dispensing shelves, then what the app does not
 * keep — with the app's balance beside empty boxes for what is really there. It says in large letters
 * that it is not the requisition, because the two used to be the same sheet. */
export function printRequisitionCheckSheet(rows: ReqCheckRow[], meta: { title: string; printedBy: string }): boolean {
  const e = escapeHtml;
  const inBoxes = (r: ReqCheckRow) => (r.qty !== null && r.packSize && r.packSize > 1 && r.qty >= r.packSize ? ` <span class="s">(${num(Math.floor(r.qty / r.packSize))} กล่อง${r.qty % r.packSize ? ' + ' + num(r.qty % r.packSize) : ''})</span>` : '');
  const groups = [
    { label: 'ห้อง substock', rows: rows.filter((r) => r.qty !== null && !r.shelf) },
    { label: 'ชั้นหน้างาน — ยาที่ไม่มี substock', rows: rows.filter((r) => r.qty !== null && r.shelf) },
    { label: 'แอปไม่มียอด — นับแล้วเขียนในใบขอเบิกเอง', rows: rows.filter((r) => r.qty === null) },
  ].filter((g) => g.rows.length > 0);
  let n = 0;
  const line = (r: ReqCheckRow) => `<tr><td class="no">${++n}</td><td class="c b${(r.bin || '').length > 7 ? ' long' : ''}">${shelf(r.bin)}</td><td class="c nw s">${e(r.code || '—')}</td><td class="nm">${drug(r.name, r.unit)}</td><td class="r">${r.qty === null ? `<span class="s">นับเป็น</span> <b>${unitOf(r.unit)}</b>` : `<b>${num(r.qty)}</b> ${unitOf(r.unit).replace(/\s*\(.*$/, '')}${inBoxes(r)}`}</td><td class="c">${r.counted ? '✓' : '☐'}</td><td></td></tr>`;
  const body = groups.map((g) => (groups.length > 1 || g.rows[0]!.qty === null || g.rows[0]!.shelf ? `<tr class="grp"><td colspan="7">${g.label} (${g.rows.length} รายการ)</td></tr>` : '')
    + g.rows.slice().sort((a, b) => binCompare(a.bin, b.bin) || a.name.localeCompare(b.name, 'th')).map(line).join('')).join('');
  return printDoc({
    title: 'ใบตรวจนับก่อนเบิก — ยา' + meta.title, banner: 'ใช้ในห้องยาเท่านั้น ไม่ใช่ใบขอเบิก — ไม่ต้องส่งคลัง', printedBy: meta.printedBy, facts: ['จำนวน ' + rows.length + ' รายการ เรียงตามชั้น'],
    sub: 'ยอดตรงให้ติ๊ก ☐ · ไม่ตรงให้เขียนจำนวนที่นับได้ แล้วแก้ในแอปก่อนออกใบขอเบิก',
    css: `
  td { height: 5.5mm; padding-top: 0.2mm; padding-bottom: 0.2mm; line-height: 1.2; } .nm { font-size: 10pt; line-height: 1.15; } .long { font-size: 8.5pt; line-height: 1.05; padding-left: 0; padding-right: 0; } .sg { margin-top: 7mm; line-height: 1.35; }`,
    body: `<table><thead><tr><th class="no">ที่</th><th style="width:18mm">ชั้น</th><th style="width:14mm">รหัสยา</th><th>รายการยา</th><th style="width:42mm">ยอดในแอป</th><th style="width:9mm">ตรง</th><th style="width:28mm">นับได้จริง</th></tr></thead><tbody>${body}</tbody></table>`,
    signers: [{ role: 'ผู้ตรวจนับ' }, { role: 'ผู้แก้ยอดในระบบ' }],
  });
}
