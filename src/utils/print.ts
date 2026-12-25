import { qrSvgMarkup } from './qr';
import { fitSingleLineFontSizePx, splitTitleForDisplay, planStripTitle, MIN_CONDENSE } from './labelName';
import { fiscalYear, thDateLong } from './format';
import { HOSPITAL_CREST_DATA_URI } from './crestImage';
import { boxBreakdownLabel } from '../store/selectors';
import { ROUTES, routeGroupLabel, type RouteType } from '../data/routes';
import type { DailyMetrics } from '../types';

// The real crest (see HospitalCrest.tsx / crestImage.ts) as a plain <img>, sized to fit an
// sizePx-tall box while keeping its real (non-square) aspect ratio — the source crop is
// wider than tall, and stretching it to a forced square would visibly distort it.
function crestImgMarkup(sizePx: number): string {
  return `<img src="${HOSPITAL_CREST_DATA_URI}" alt="ตรารพ.กรงปินัง" style="height:${sizePx}px;width:auto;display:block;" />`;
}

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

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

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
const MIN_BINCODE_PT = 6;
// .strip .bin is 12mm wide with 1mm padding on every side and a 0.3mm right border (all inside
// its box-sizing: border-box width) — content width left for the code text itself:
// 12 − 1×2 − 0.3 = 9.7mm. Recompute this if .strip .bin's width/padding/border changes.
const STRIP_BINCODE_MAX_WIDTH_PX = 9.7 * MM_TO_PX;
function bincodeFontSizePt(bin: string): number {
  const fittedPx = fitSingleLineFontSizePx(
    bin,
    STRIP_BINCODE_MAX_WIDTH_PX,
    MAX_BINCODE_PT * PT_TO_PX,
    MIN_BINCODE_PT * PT_TO_PX,
  );
  return fittedPx / PT_TO_PX;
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
            <div class="bincode" style="font-size:${bincodeFontSizePt(l.bin || '')}pt">${escapeHtml(l.bin || '')}</div>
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
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: ${isStrip ? '8.5mm 5mm' : '10mm'}; }
  * { box-sizing: border-box; }
  /* Bug fix: this sheet listed 'Noto Sans Thai' as its primary font but — unlike every other
     print sheet in this file (pick list, executive summary, substock card, KPI report), all of
     which load it from Google Fonts — never actually loaded it from anywhere, so it silently
     fell through to whatever generic system-ui/sans-serif font happens to be installed on the
     printing device: inconsistent with the rest of the app's deliberately-chosen official
     typeface, and on some setups noticeably worse Thai glyph rendering at the small sizes this
     sheet uses. Sarabun (the closest freely-loadable match to TH Sarabun New, the Thai
     government's 2015-mandated official-document typeface — see printPickListSheet's own doc
     comment) is now loaded the same way as every other sheet, with 'Noto Sans Thai'/system-ui
     kept as the fallback if a label gets printed before the web font finishes loading. */
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; }
  .sheet {
    display: grid;
    ${isStrip
      ? 'grid-template-columns: repeat(2, 100mm); grid-auto-rows: 20mm; gap: 0; justify-content: center;'
      /* minmax(0, 1fr): plain 1fr has an auto minimum, so a column holding a long unbreakable lot code grew wider than its neighbours (live print:
         columns 1–2 about 47 mm, 3–4 about 40 mm, and the lot code — the manual-entry fallback — wrapped in the narrow ones). 3 columns of about 61 mm
         give the whole lot code one line and the name two, instead of 4 squeezed columns where every code broke at its last hyphen. */
      : 'grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3mm;'}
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
  .strip .bin .bincode { font-weight: 800; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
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
  }
  window.onload = function () {
    // Bug fix (print timing): window.onload fires once the Google Fonts stylesheet LINK has
    // loaded and the CSSOM is built — it does NOT wait for the @font-face glyph files (Sarabun
    // woff2) referenced inside that stylesheet to actually finish downloading, since font
    // loading is asynchronous and decoupled from the page's own load event. Calling print()
    // right on load could fire while Sarabun is still downloading on a slow/first-load device,
    // silently falling back to the declared fallback font for that print job instead of the
    // intended official Sarabun (the typeface Thai government documents are supposed to use —
    // see this sheet's own comment on that). document.fonts.ready resolves once every font
    // actually used on the page has finished loading; raced against a short timeout in case a
    // browser's Font Loading API support is flaky, so a real failure still prints rather than
    // hanging forever.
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
  extra: { approveCol?: boolean; /** the requisition's own signature block: two by two, a dotted line over each printed name, as on the old sheet */ signers?: SheetSigner[]; /** one bold line above the table, for what the reader must not miss */ banner?: string } = {},
): boolean {
  // `order` (when any row sets it) sorts first, bin-order as the tie-break for the rest — a row
  // with no `order` (never set, by either of the two bin-sorted callers, or a stray row this
  // one caller somehow didn't assign one to) always sorts AFTER every row that has one, never
  // guessed into the middle of the sheet's own sequence. When NO row sets `order` (the two
  // existing callers), every row compares equal on the first term and this is byte-for-byte the
  // original bin-only sort.
  const sorted = rows.slice().sort((a, b) =>
    (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || a.bin.localeCompare(b.bin));
  const now = Date.now();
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
  const qtyCell = (r: PickListRow) => showParCols && r.boxes
    ? `<td class="qty"><span class="qtybox">${r.boxes.toLocaleString('en-US')} กล่อง</span> <span class="qtysub">(${r.qty.toLocaleString('en-US')} ${escapeHtml(r.unit)})</span></td>`
    // a unit that starts with a figure ("30 dose/กล่อง") would run into the quantity: "44 30 dose" reads as 4,430
    : `<td class="qty">${r.qty.toLocaleString('en-US')} ${/^\d/.test(r.unit.trim()) ? '× ' : ''}<span class="unit">${escapeHtml(r.unit)}</span></td>`;
  const num = (v: number | string | undefined) => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('en-US') : escapeHtml(v));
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
      <td class="par">${num(r.par)}</td><td class="curbal">${num(r.curBalance)}</td>
      ${showCarryOver ? `<td class="carryover">${r.carryOver ? num(r.carryOver) : '—'}</td>` : ''}
      <td class="qty">${r.boxes ? `<span class="qtybox">${num(r.boxes)} กล่อง</span> <span class="qtysub">(${num(r.qty)})</span>` : num(r.qty)}</td>
      <td class="approve"></td>
      <td class="check">☐</td>
    </tr>`;
  const rowHtml = (r: PickListRow, i: number) => approveCol ? reqRowHtml(r, i) : `<tr>
      <td class="n">${i + 1}</td>
      <td class="bin">${escapeHtml(r.bin || '—')}</td>
      ${showPickBin ? `<td class="pickbin">${escapeHtml(r.pickBin || '—')}${r.pickBinQty != null ? `<div class="pickbinsub">${r.pickBinQty.toLocaleString('en-US')} ${escapeHtml(r.unit)}</div>` : ''}</td>` : ''}
      ${showWhCode ? `<td class="whcode">${escapeHtml(r.whCode || '—')}</td>` : ''}
      <td class="name">${escapeHtml(r.name)}${r.note ? `<div class="note${r.noteCritical ? ' notecrit' : ''}">${r.noteCritical ? '⚠ ' : 'หมายเหตุ: '}${escapeHtml(r.note)}</div>` : ''}</td>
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
      const header = nonEmptyGroupCount > 1 ? `<tr class="grouphead"><td colspan="${colCount}">${escapeHtml(g.label)} (${g.rows.length} รายการ)</td></tr>` : '';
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

  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>${escapeHtml(heading)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  /* Real-world request: "ใบปริ้นใบเติมหน้างาน หรือเบิกจากคลัง ใช้พื้นที่เยอะทำให้เปลืองกระดาษ
     ช่วยลดพื้นที่การใช้แต่ข้อมูลยังครบถ้วนเหมือนเดิม" — this sheet (shared by ใบจัดยาเติมชั้น,
     ใบเติมหน้างานประจำวัน, and ใบขอเบิกจากคลังใหญ่, exactly the three documents named) is the one
     genuinely long one in this file: a real run can list most of the ~580-med formulary, so every
     mm of margin/padding here is multiplied by hundreds of rows. First pass (spacing only): page
     margin/letterhead/table padding tightened while keeping every column/row/piece of information
     exactly as it was, with body/table text held at 9.5–10pt — explicitly NOT trading readability
     for page count.
     Follow-up real-world request (this round): "ใบเบิกคลังยาสามารถลดขนาดฟอนต์ให้ประหยัดพื้นที่กระดาษ
     ได้อีกมั้ยครับ" — asked explicitly to go further and accept smaller text this time (offered the
     spacing-only option again first; this was the one chosen). Every font-size below is cut by
     roughly 1pt from the first pass. The drug-name column — the one safety-critical read on this
     sheet (see .name's own comment) — drops too (11.5pt → 10.5pt) but deliberately keeps the SAME
     ~1pt gap over body text it always had, so the "this one column is bigger, read it first"
     signal this sheet relies on for pick-safety is preserved relative to everything else, not
     flattened out by this pass. */
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  /* Sarabun is the closest freely-loadable match to TH Sarabun New — the typeface the 2015
     cabinet resolution set as the standard for official Thai government documents — with
     'Noto Sans Thai'/system sans as a fallback if the page prints before the web font loads. */
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; color: #14211a; font-size: 9.5pt; }

  .letterhead { display: flex; align-items: center; gap: 3mm; padding-bottom: 1.5mm; border-bottom: 1pt solid #14211a; }
  .letterhead .crest { flex: none; display: flex; align-items: center; }
  .letterhead .org .h1 { font-size: 12pt; font-weight: 700; line-height: 1.2; }
  .letterhead .org .h2 { font-size: 8.5pt; color: #444; line-height: 1.2; }

  .doctitle { text-align: center; font-size: 12.5pt; font-weight: 700; margin: 2mm 0 1mm; letter-spacing: .01em; }
  .docsub { text-align: center; font-size: 8.5pt; color: #555; margin-bottom: 2mm; }
  .docban { margin: 1.5mm 0; padding: 1.5mm 3mm; border: 0.5mm solid #111; font-size: 10pt; font-weight: 700; text-align: center; }

  /* Real-world request (ใบขอเบิกคลังยา/ใบเติมหน้างาน — this round): "ยังเปลืองกระดาษอยู่", this time
     backed by a real HOSxP-system printout the request compared against — a much plainer 8-column
     sheet with no letterhead crest/org block and no metadata box at all, fitting ~28 rows/page vs
     this sheet's measured 31 (after the qty-cell fix in the same round). This sheet deliberately
     keeps its crest/letterhead (official-document identity, per the 2015 cabinet resolution
     standard already cited above) and its metadata (who printed it and when — real provenance the
     old blank handwritten "วันที่..." line never had), so it was never going to match that bare
     printout row-for-row — but the metabox itself was still carrying more height than its 4 plain
     label/value pairs need: a bordered 2-ROW×4-cell TABLE, when every value here is short enough
     to read as one line. Collapsed to a single flex row (same .k/.v classes, same 4 values, same
     border/background treatment per pair) — measured (Playwright/Chromium, not guessed) at 6.3mm
     instead of the old 12.72mm, exactly halved, with zero information removed. */
  .metabox { display: flex; flex-wrap: wrap; gap: 0; font-size: 8.5pt; margin-bottom: 2mm; border: 0.6pt solid #b8c4bd; border-radius: 1mm; overflow: hidden; }
  .metabox .pair { display: flex; align-items: stretch; }
  .metabox .k { background: #eef6f6; font-weight: 700; color: #245a59; white-space: nowrap; padding: 1mm 2mm; display: flex; align-items: center; }
  .metabox .v { white-space: nowrap; padding: 1mm 2.5mm 1mm 2mm; display: flex; align-items: center; border-right: 0.6pt solid #b8c4bd; }
  .metabox .pair:last-child .v { border-right: none; }

  /* Bug fix (print pagination): a genuinely long pick/replenish list (this formulary runs
     ~580 meds) can span many pages — nothing here kept a single row's own top/bottom halves
     from splitting across the page cut. Same fix as the other print sheets' tables in this file. */
  table.rows { width: 100%; border-collapse: collapse; font-size: 9pt; }
  table.rows tr { break-inside: avoid; }
  table.rows th { text-align: left; font-size: 8pt; font-weight: 700; color: #14211a; background: #eef6f6; border: 0.6pt solid #9fb8b8; padding: 1.1mm 2mm; }
  table.rows td { padding: 1.1mm 2mm; border: 0.5pt solid #cdd6d1; }
  table.rows tbody tr:nth-child(even) { background: #f8faf9; }
  /* Route-group header row (see PickListRow.route's own doc comment) — a full-width row inside
     the SAME table (not a separate table per group) so the printed sheet stays one continuous,
     numbered checklist across groups — no thead repeats, no page-break oddities from splitting
     into multiple tables. Distinct from the even/odd striping above (its own background always
     wins via source order) so a group header never gets mistaken for a data row at a glance. */
  table.rows tr.grouphead td { background: #e4efe9; color: #17552f; font-weight: 700; font-size: 9pt; padding: 1.4mm 2mm; border: 0.6pt solid #9fb8b8; }
  .n { width: 7mm; color: #667; text-align: center; }
  /* Real-world request: "คอลัมน์ชั้นวางยา และหยิบจาก substock สามารถทำให้แคบกว่านี้ได้...ส่วน
     รายการความกว้างคอลัมน์ให้เพิ่มพื้นที่หน่อย" — bin/shelf codes (nowrap) rarely need the room
     this originally gave them; trimmed so the drug-name column (no fixed width of its own —
     auto table layout gives it whatever's left) gets more of the page back. An outlier long
     code still just grows its own column (nowrap never clips), same as before. */
  .bin { width: 14mm; font-weight: 700; white-space: nowrap; }
  .pickbin { width: 16mm; font-weight: 700; white-space: nowrap; color: #245a59; }
  /* รหัสยาคลัง (printWarehouseRequestList only — see PickListRow.whCode's own doc comment) —
     a plain code, same narrow/nowrap treatment as .bin, since it's an identifier to scan, not
     prose. Bug fix (measured, not guessed — see qty's own comment below): a real browser render
     of the longest realistic code (7 digits, e.g. "1100002") only ever needs ~14.4mm including
     cell padding; the old 18mm was never actually earning its keep, so the surplus moved to
     qty below, which measurably needed it. */
  .whcode { width: 15mm; white-space: nowrap; color: #556; }
  /* ยาที่ค้าง (printWarehouseRequestByCategory only — see PickListRow.carryOver's own doc
     comment) — a small flag number, amber like .note above since it's the same "worth a
     second look, not an error" severity. */
  .approve { width: 22mm; }
  .carryover { width: 16mm; text-align: right; font-weight: 700; color: #a15c00; }
  .pickbinsub { font-size: 7pt; color: #667; font-weight: 400; margin-top: 0.3mm; white-space: normal; }
  /* Real-world request: "อยากให้ชื่อรายการยามีความเด่น เพื่อป้องกันการหยิบยาผิด" — the drug name is
     the single safety-critical read on every row of this sheet (picking the wrong med off the
     shelf is the actual failure this guards against), so it gets its own larger/bolder weight
     instead of blending into the same body text as every other column. Kept ~1pt above body
     text through the later font-shrink pass above too — see that comment for why. */
  .name { font-size: 10.5pt; font-weight: 700; }
  /* Real-world request (this round): "ใบเบิกคลังยา...ยังเปลืองกระดาษอยู่" — this column used to be
     the SINGLE biggest forced cost on this sheet: qtyCell() rendered the box count and the real
     unit count as two stacked block-level lines, which meant EVERY row on this sheet (every
     caller that sets 'boxes' sets showParCols too — see qtyCell() above) was at least 2 lines
     tall, regardless of whether the drug name itself needed to wrap or not. A real-browser
     measurement (not a guess — scratchpad script rendering actual generated HTML through
     Playwright/Chromium) confirmed a uniform-height sheet at 2 lines/row; now rendered as one
     line ("56 กล่อง (5,625 เม็ด)") instead. 30mm was ALSO measured, not guessed: the realistic
     worst case this formulary can produce (a 3-digit box count with a 5-digit real quantity,
     e.g. "199 กล่อง (19,999 เม็ด)") needs ~27.4mm of text plus this cell's own padding — 30mm
     clears that with margin to spare without reaching all the way to the literal (and
     unrealistic for any real par/floor value here) worst case of 5-digit boxes. */
  .qty { width: 30mm; font-weight: 700; text-align: right; }
  /* the requisition carries every column, so each gets a fixed share and the drug name takes all that is left */
  .req { table-layout: fixed; } table.req th, table.req td { padding: 0.9mm 1.4mm; } .req td.name { font-size: 10pt; line-height: 1.25; overflow-wrap: anywhere; } .req .size { white-space: nowrap; } .req .whcode { width: 15mm; } .req .strength { width: 23mm; overflow-wrap: anywhere; } .req .unitcol { width: 20mm; } .req .par { width: 12mm; text-align: right; } .req .curbal { width: 12mm; } .req .carryover { width: 12mm; } .req .qty { width: 27mm; } .req .approve { width: 14mm; } .req .check { width: 6mm; }
  .qty .qtybox, .qty .qtysub, .qty .unit { display: inline-block; } /* a long unit moves to a line of its own instead of squeezing the drug names */
  /* Bug fix (measured): a bare "☐" glyph needs ~5mm including padding — 10mm was pure surplus,
     moved to qty above, which measurably needed it (see qty's own comment). */
  .check { width: 8mm; text-align: center; font-size: 11pt; }
  .note { font-size: 7.5pt; color: #a15c00; font-weight: 600; margin-top: 0.5mm; }
  /* Real-world request: "...ให้มีหมายเหตุไว้ว่า substock เป็น 0 เพื่อที่จะแก้ไขปัญหาที่ยาขาดครับ" — a
     zero-substock row (printTodayReplenishList) is a real shortage to escalate, not just the
     ordinary "picked less than full par" heads-up .note already covers, so it reads in red/
     bold instead of amber — it should be the one thing on the row the eye can't skip past. */
  .notecrit { color: #b3261e; font-weight: 700; }
  /* Par/คงเหลือ (ใบขอเบิกจากคลังใหญ่ only — see PickListRow.par's own doc comment) — narrow
     plain-number columns, kept visually lighter than .qty (which is the actual action item on
     this sheet) so the reviewer's eye still lands on "เบิกเท่าไหร่" first. */
  /* .par is also reused for printTodayReplenishList's "Min / Max" combined text (PickListRow.par
     can be a string there — see its own doc comment), noticeably wider than a plain number like
     printWarehouseRequestList's own substock par — centered and given more room so "9,999 / 9,999"
     never wraps or crowds the next column. */
  .par { width: 20mm; text-align: center; color: #556; }
  .curbal { width: 14mm; text-align: right; color: #556; }
  .qtybox { font-weight: 700; }
  .qtysub { font-size: 7pt; color: #667; font-weight: 400; }

  .heldsection { margin-top: 3mm; }
  .heldsection .heldtitle { font-size: 9.5pt; font-weight: 700; color: #8a2e2e; margin-bottom: 1mm; }
  .heldsection .heldsub { font-size: 8pt; color: #666; margin-bottom: 1.2mm; }
  table.held { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
  table.held tr { break-inside: avoid; }
  table.held th { text-align: left; font-size: 8pt; font-weight: 700; color: #8a2e2e; background: #fbeceb; border: 0.6pt solid #e3b6b3; padding: 1mm 2mm; }
  table.held td { padding: 1.1mm 2mm; border: 0.5pt solid #e8d3d2; }
  table.held tbody tr:nth-child(even) { background: #fdf6f5; }
  .heldsince { width: 32mm; white-space: nowrap; color: #666; }

  .signers { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm 14mm; margin-top: 12mm; break-inside: avoid; text-align: center; font-size: 11pt; line-height: 1.7; }
  .signers .dots { width: 62mm; margin: 0 auto 1mm; border-bottom: 1.3pt dotted #14211a; }
  .signoff { display: flex; justify-content: space-between; gap: 8mm; margin-top: 5mm; break-inside: avoid; }
  .signoff .sig { flex: 1; text-align: center; font-size: 8.5pt; }
  .signoff .sig .line { border-bottom: 0.6pt solid #14211a; height: 6mm; }
  .signoff .sig .lbl { margin-top: 1mm; font-weight: 700; }
  .signoff .sig .date { margin-top: 2mm; color: #555; }

  @media screen {
    body { background: #eee; padding: 14mm; }
    .sheet { background: #fff; padding: 14mm 12mm; margin: 0 auto; max-width: 210mm; box-shadow: 0 0 0 1px #ddd; }
  }
</style></head>
<body>
  <div class="sheet">
    <div class="letterhead">
      <div class="crest">${crestImgMarkup(44)}</div>
      <div class="org">
        <div class="h1">โรงพยาบาลกรงปินัง</div>
        <div class="h2">ห้องยา ฝ่ายเภสัชกรรม</div>
      </div>
    </div>
    <div class="doctitle">${escapeHtml(heading)}</div>
    <div class="docsub">${escapeHtml(subheading)}</div>
    ${extra.banner ? `<div class="docban">${escapeHtml(extra.banner)}</div>` : ''}
    <div class="metabox">
      <div class="pair"><div class="k">วันที่</div><div class="v">${escapeHtml(thDateLong(now))}</div></div>
      <div class="pair"><div class="k">จำนวนรายการ</div><div class="v">${sorted.length} รายการ</div></div>
      <div class="pair"><div class="k">ผู้จัดทำรายการ</div><div class="v">${escapeHtml(meta.printedBy || '—')}</div></div>
      <div class="pair"><div class="k">วันที่จัดพิมพ์เอกสาร</div><div class="v">${escapeHtml(new Date(now).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }))}</div></div>
    </div>
    <table class="rows${approveCol ? ' req' : ''}">
      <thead><tr>${approveCol ? `<th class="n">ที่</th><th class="whcode">รหัสยา</th><th class="name">รายการยา</th><th class="strength">ความแรง</th><th class="unitcol">หน่วย</th><th class="par">Max</th><th class="curbal">คงเหลือ</th>${showCarryOver ? '<th class="carryover">ยาที่ค้าง</th>' : ''}<th class="qty">จำนวนขอเบิก</th><th class="approve">อนุมัติ</th><th class="check">✓</th></tr></thead>` : `<th class="n">ลำดับ</th><th class="bin">${escapeHtml(colLabels.bin)}</th>${showPickBin ? `<th class="pickbin">${escapeHtml(colLabels.pickBin || 'หยิบจาก (substock)')}</th>` : ''}${showWhCode ? `<th class="whcode">รหัสยาคลัง</th>` : ''}<th class="name">รายการยา</th>${showParCols ? `<th class="par">${escapeHtml(colLabels.par || 'Par')}</th><th class="curbal">${escapeHtml(colLabels.curBalance || 'คงเหลือ')}</th>` : ''}${showCarryOver ? `<th class="carryover">ยาที่ค้าง</th>` : ''}<th class="qty">${escapeHtml(colLabels.qty)}</th><th class="check">✓</th></tr></thead>`}
      <tbody>${body}</tbody>
    </table>
    ${heldRows.length ? `<div class="heldsection">
      <div class="heldtitle">⏸ ยาขาดชั่วคราว (${heldRows.length} รายการ — ไม่รวมอยู่ในรายการข้างต้น)</div>
      <div class="heldsub">รอดำเนินการจัดหา — ไม่ต้องเบิก/เติมรายการเหล่านี้จนกว่าจะมีของเข้ามาจริง</div>
      <table class="held">
        <thead><tr><th>รายการยา</th><th>เหตุผล</th><th class="heldsince">ขาดตั้งแต่</th><th class="heldsince">คาดว่าจะมีของ</th></tr></thead>
        <tbody>${heldBody}</tbody>
      </table>
    </div>` : ''}
    ${extra.signers ? `<div class="signers">${extra.signers.map((s) => `<div><div class="dots"></div><div>( ${s.name.trim() ? escapeHtml(s.name.trim()) : '&nbsp;'.repeat(44)} )</div><div>${escapeHtml(s.role)}</div></div>`).join('')}</div>` : `<div class="signoff">
      ${signoffLabels.map((lbl) => `<div class="sig"><div class="line"></div><div class="lbl">${escapeHtml(lbl)}</div><div class="date">วันที่ ____ /____ /______</div></div>`).join('')}
    </div>`}
  </div>
  <script>window.onload = function () {
    // Bug fix (print timing): window.onload fires once the Google Fonts stylesheet LINK has
    // loaded and the CSSOM is built — it does NOT wait for the @font-face glyph files (Sarabun
    // woff2) referenced inside that stylesheet to actually finish downloading, since font
    // loading is asynchronous and decoupled from the page's own load event. Calling print()
    // right on load could fire while Sarabun is still downloading on a slow/first-load device,
    // silently falling back to the declared fallback font for that print job instead of the
    // intended official Sarabun (the typeface Thai government documents are supposed to use —
    // see this sheet's own comment on that). document.fonts.ready resolves once every font
    // actually used on the page has finished loading; raced against a short timeout in case a
    // browser's Font Loading API support is flaky, so a real failure still prints rather than
    // hanging forever.
    var go = function () { window.print(); };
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
  const openingRow = meta.openingBalance !== undefined ? `<tr style="background:#f3f6f4">
      <td class="no">—</td>
      <td class="date" style="font-style:italic;color:#245a59">ยอดยกมา</td>
      <td class="type"></td>
      <td class="num"></td>
      <td class="num"></td>
      ${hasAdj ? '<td class="num"></td>' : ''}
      <td class="num bal">${meta.openingBalance.toLocaleString('en-US')}</td>
      <td class="by"></td>
    </tr>` : '';
  // Real-world request: "ในส่วนบัตรสต็อคหรือบัตรหน้างาน เขียนรูปแบบนี้ด้วยเพื่อให้ง่ายต่อการมอง
  // ข้อมูล" — the printed card's รับ/จ่าย/คงเหลือ columns get the same "1x60" box breakdown
  // already shown on screen (SubstockCardScreen) and in the cart (TransferScreen), via the same
  // boxBreakdownLabel() helper. `?.includes('x')` skips the sub-line for a sub-one-box remainder
  // (nothing useful to add under a number that's already shown in full).
  const boxSub = (qty: number): string => {
    const label = med.packSize ? boxBreakdownLabel({ packSize: med.packSize, unit: med.unit }, qty, true) : undefined;
    return label?.includes('x') ? `<br><span style="font-size:7.5pt;font-weight:500;color:#667">${escapeHtml(label)}</span>` : '';
  };
  const body = openingRow + rows
    .map((r, i) => {
      // Real-world request: "อยากให้ข้อมูลแต่ละประเภทแถบสีคนละสีเพื่อแยกให้ชัดเจน" — same left
      // accent bar the on-screen ledger gives this exact type (TYPE_META, SubstockCardScreen.tsx),
      // via TX_TYPE_COLOR_HEX's literal-hex mirror of those colors.
      const accent = (r.type && TX_TYPE_COLOR_HEX[r.type]) || '#c7cbc3';
      return `<tr${r.balance < 0 ? ' style="background:#fbeceb"' : ''}>
      <td class="no">${i + 1}</td>
      <td class="date">${escapeHtml(new Date(r.ts).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Asia/Bangkok' }))}</td>
      <td class="type" style="border-left:3px solid ${accent}">${escapeHtml(r.typeLabel)}${r.note ? `<br><span style="font-size:7.5pt;font-weight:500;color:#667">${escapeHtml(r.note)}</span>` : ''}</td>
      <td class="num recv">${r.received ? r.received.toLocaleString('en-US') + boxSub(Math.abs(r.received)) : ''}</td>
      <td class="num disp">${r.dispensed ? r.dispensed.toLocaleString('en-US') + boxSub(Math.abs(r.dispensed)) : ''}</td>
      ${hasAdj ? `<td class="num adj">${r.adjusted ? (r.adjusted > 0 ? '+' : '') + r.adjusted.toLocaleString('en-US') + boxSub(Math.abs(r.adjusted)) : ''}</td>` : ''}
      <td class="num bal" style="${r.balance < 0 ? 'color:#a32b22' : ''}">${r.balance.toLocaleString('en-US')}${r.balance < 0 ? ' *' : ''}${boxSub(Math.abs(r.balance))}</td>
      <td class="by">${escapeHtml(r.by)}</td>
    </tr>`;
    })
    .join('');

  // Styled after the real hand-written yellow "บัตรคุมสต็อกยา" ledger card — a boxed field
  // grid for the drug's identity up top (the way the paper card has ชื่อยา/รหัส/หน่วยนับ each
  // in their own ruled cell), then a fully grid-ruled table (vertical AND horizontal rules,
  // not just underlines) with a running-number column, same as the paper. A flat modern list
  // read fine on screen but didn't read as "the same card" once printed — this does.
  //
  // Bug fix (real-world request): this used to be its own generic gold/amber "old paper card"
  // palette with no letterhead at all — every OTHER printed sheet in the app (printPickListSheet
  // below) already carries the real hospital crest + official TH Sarabun New font + the
  // hospital's own teal brand color, and this one didn't match any of that. A pharmacist
  // printing this to file or hand to someone outside the department had no way to tell at a
  // glance which hospital it came from. Brought in line: same letterhead block, same font, and
  // the band recolored from generic gold to the hospital's own teal (--green/--green-dark),
  // with the coral brand accent as a thin rule under it instead of introducing a third color.
  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>บัตรสต็อก ${escapeHtml(med.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; color: #14211a; }

  .letterhead { display: flex; align-items: center; gap: 4mm; padding-bottom: 3mm; margin-bottom: 5mm; border-bottom: 1pt solid #14211a; }
  .letterhead .org .h1 { font-size: 14.5pt; font-weight: 700; line-height: 1.3; }
  .letterhead .org .h2 { font-size: 10.5pt; color: #444; line-height: 1.3; }

  .card { border: 1.2pt solid #004c4b; border-radius: 2mm; overflow: hidden; }
  .band { background: linear-gradient(135deg, #007371, #004c4b); color: #fff; padding: 3mm 5mm; display: flex; justify-content: space-between; align-items: center; border-bottom: 1.4pt solid #f7a68b; }
  .band .title { font-size: 13pt; font-weight: 800; letter-spacing: .02em; }
  .band .fy { font-size: 9.5pt; font-weight: 700; background: rgba(255,255,255,.18); padding: 1mm 2.6mm; border-radius: 8pt; }
  .fields { display: grid; grid-template-columns: 1fr 1fr; }
  .field { border-bottom: 0.6pt solid #cfe3e3; border-right: 0.6pt solid #cfe3e3; padding: 2.4mm 5mm; display: flex; gap: 2mm; background: #eef6f6; }
  .field:nth-child(2n) { border-right: 0; }
  .field .lbl { flex: none; font-size: 8.5pt; color: #245a59; font-weight: 700; width: 24mm; }
  .field .val { font-size: 10.5pt; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5pt; }
  /* Bug fix (print pagination): every OTHER "keep this together" block on this sheet (.field,
     .band, ...) already uses break-inside: avoid — a real ledger table (a fiscal year's worth
     of transactions) can run to many pages, and without this a browser is free to split a
     single row's own top/bottom halves across the page cut instead of pushing the whole row
     to the next page. <thead> itself already repeats on every printed page natively (Chrome/
     Firefox both treat it as a table-header-group), so this is the one piece that was missing. */
  tr { break-inside: avoid; }
  th { text-align: center; font-size: 8.5pt; color: #14211a; background: #eef6f6; border: 0.6pt solid #9fb8b8; padding: 2mm 2mm; font-weight: 700; }
  th.num, td.num { text-align: right; }
  td { padding: 1.8mm 2.6mm; border: 0.4pt solid #cdd6d1; text-align: left; }
  td.no { text-align: center; color: #667; width: 9mm; font-size: 9pt; }
  td.date { width: 22mm; }
  td.type { font-size: 9pt; }
  .recv { color: #175554; font-weight: 700; }
  .disp { color: #a32b22; font-weight: 700; }
  .bal { font-weight: 700; }
  .by { font-size: 9pt; color: #667; }
  /* Period summary — mirrors the on-screen SummaryTile cards (รับเข้ารวม/เติมหน้างานรวม) that
     used to only exist on screen; without them the printed sheet made someone re-derive the
     same totals by hand-adding every row in the table. */
  .totals { display: flex; border-top: 0.6pt solid #cfe3e3; }
  .totals .t { flex: 1; padding: 2.4mm 5mm; border-right: 0.6pt solid #cfe3e3; }
  .totals .t:last-child { border-right: 0; }
  .totals .k { display: block; font-size: 8pt; color: #245a59; font-weight: 700; }
  .totals .v { display: block; font-size: 12pt; font-weight: 800; margin-top: 0.5mm; }
  .totals .v.recv { color: #175554; }
  .totals .v.disp { color: #a32b22; }
  /* Ledger-vs-shelf tie-out — puts "what the paper trail says" next to "what's really on the
     shelf right now" side by side, so a mismatch (see the ยอดจากประวัติ... banner on screen) is
     visible on the printed page itself, not only discoverable by opening the app. .off tints
     it amber the same way the on-screen mismatch banner does. */
  td.adj { color: #8a5407; font-weight: 700; background: #fdf3e2; }
  .tieout { display: flex; border-top: 0.6pt solid #cfe3e3; background: #fbf6ea; }
  .tieout.off { background: #fdf3e2; }
  .tieout .t { flex: 1; padding: 2.4mm 5mm; border-right: 0.6pt solid #f0dfbc; }
  .tieout .t:last-child { border-right: 0; }
  .tieout .k { display: block; font-size: 8pt; color: #8a5407; font-weight: 700; }
  .tieout .v { display: block; font-size: 12pt; font-weight: 800; margin-top: 0.5mm; }
  .note { font-size: 8pt; color: #a32b22; line-height: 1.5; padding: 2mm 5mm; background: #fbeceb; border-top: 0.6pt solid #cfe3e3; }
  .foot { display: flex; justify-content: space-between; font-size: 8.5pt; color: #245a59; padding: 2.5mm 5mm; border-top: 0.6pt solid #cfe3e3; background: #eef6f6; }
  @media screen {
    body { background: #eee; padding: 14mm; }
    .sheet { background: #fff; padding: 10mm; margin: 0 auto; max-width: 210mm; box-shadow: 0 2px 14px rgba(0,0,0,.15); }
  }
</style></head>
<body>
  <div class="sheet">
    <div class="letterhead">
      <div class="crest">${crestImgMarkup(52)}</div>
      <div class="org">
        <div class="h1">โรงพยาบาลกรงปินัง</div>
        <div class="h2">ห้องยา ฝ่ายเภสัชกรรม</div>
      </div>
    </div>
    <div class="card">
      <div class="band"><span class="title">${escapeHtml(med.heading || 'บัตรคุมสต็อกยา (Substock)')}</span><span class="fy">ปีงบประมาณ ${fy}</span></div>
      <div class="fields">
        <div class="field"><span class="lbl">ชื่อยา</span><span class="val">${escapeHtml(med.name)}</span></div>
        <div class="field"><span class="lbl">รหัสยา</span><span class="val">${escapeHtml(med.code)}</span></div>
        <div class="field"><span class="lbl">หน่วยนับ</span><span class="val">${escapeHtml(med.unit)}</span></div>
        <div class="field"><span class="lbl">${escapeHtml(med.parLabel || 'par substock')}</span><span class="val">${med.parSub.toLocaleString('en-US')} ${escapeHtml(med.unit)}</span></div>
      </div>
      <table>
        <thead><tr><th style="width:9mm">ลำดับ</th><th style="width:22mm">วันที่</th><th>ประเภท / รายละเอียด</th><th class="num">รับ</th><th class="num">จ่าย</th>${hasAdj ? '<th class="num">ปรับ (นับ)</th>' : ''}<th class="num">คงเหลือ</th><th>ผู้บันทึก</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
      ${rows.length === 0 ? '<div style="text-align:center;color:#245a59;padding:12mm 0;">รายการยานี้ยังไม่มีประวัติการเคลื่อนไหวในระบบสำรองคลังย่อย (Substock)</div>' : ''}
      ${meta.totals ? `<div class="totals">
        <div class="t"><span class="k">รับเข้ารวม</span><span class="v recv">${meta.totals.received.toLocaleString('en-US')} ${escapeHtml(med.unit)}</span></div>
        <div class="t"><span class="k">เติมหน้างานรวม</span><span class="v disp">${meta.totals.dispensed.toLocaleString('en-US')} ${escapeHtml(med.unit)}</span></div>
      </div>` : ''}
      ${meta.liveBalance !== undefined ? (() => {
        const lastBal = rows.length ? rows[rows.length - 1].balance : (meta.openingBalance ?? 0);
        const tie = lastBal === meta.liveBalance;
        return `<div class="tieout${tie ? '' : ' off'}">
          <div class="t"><span class="k">ยอดคงเหลือตามประวัติ (รายการล่าสุด)</span><span class="v">${lastBal.toLocaleString('en-US')} ${escapeHtml(med.unit)}</span></div>
          <div class="t"><span class="k">ยอดคงเหลือจริงในปัจจุบัน (เรียลไทม์)</span><span class="v">${meta.liveBalance.toLocaleString('en-US')} ${escapeHtml(med.unit)}</span></div>
        </div>${!tie ? '<div class="note">หมายเหตุ: ยอดคงเหลือทั้งสองรายการข้างต้นไม่สอดคล้องกัน โปรดตรวจสอบรายละเอียดเพิ่มเติมในระบบบันทึกการตรวจสอบ (Audit Log)</div>' : ''}`;
      })() : ''}
      ${hasNegative ? '<div class="note">หมายเหตุ: ยอดคงเหลือในรายการนี้คำนวณจากประวัติการทำธุรกรรมภายในระบบเท่านั้น ปรากฏเป็นจำนวนติดลบเนื่องจากมีสต็อกยกยอดเริ่มต้นหรือรายการก่อนการบันทึกข้อมูลในระบบซึ่งไม่ปรากฏในประวัตินี้ มิใช่ยอดคงเหลือที่แท้จริงบนชั้นวาง โปรดตรวจสอบยอดคงเหลือที่แท้จริงผ่านหน้าจอ "บัตรสต็อก substock" เท่านั้น</div>' : ''}
      <div class="foot"><span>ห้องยา ${med.ward === 'ipd' ? 'IPD' : 'OPD'} · รพ.กรงปินัง · จัดพิมพ์โดย: ${escapeHtml(meta.printedBy || '—')}</span><span>จัดพิมพ์จากระบบเมื่อวันที่ ${escapeHtml(now.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }))}</span></div>
    </div>
  </div>
  <script>window.onload = function () {
    // Bug fix (print timing): window.onload fires once the Google Fonts stylesheet LINK has
    // loaded and the CSSOM is built — it does NOT wait for the @font-face glyph files (Sarabun
    // woff2) referenced inside that stylesheet to actually finish downloading, since font
    // loading is asynchronous and decoupled from the page's own load event. Calling print()
    // right on load could fire while Sarabun is still downloading on a slow/first-load device,
    // silently falling back to the declared fallback font for that print job instead of the
    // intended official Sarabun (the typeface Thai government documents are supposed to use —
    // see this sheet's own comment on that). document.fonts.ready resolves once every font
    // actually used on the page has finished loading; raced against a short timeout in case a
    // browser's Font Loading API support is flaky, so a real failure still prints rather than
    // hanging forever.
    var go = function () { window.print(); };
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
  const now = Date.now();
  const toneColor = (t?: string) => t === 'red' ? '#b3261e' : t === 'amber' ? '#a15c00' : t === 'green' ? '#175554' : '#14211a';
  const statCards = stats
    .map((s) => `<div class="stat">
      <div class="v" style="color:${toneColor(s.tone)}">${escapeHtml(s.value)}</div>
      <div class="l">${escapeHtml(s.label)}</div>
      ${s.note ? `<div class="n">${escapeHtml(s.note)}</div>` : ''}
    </div>`)
    .join('');
  const rowsHtml = (rows: ExecSummaryRow[], aLabel: string, bLabel: string) => `<table class="rows">
    <thead><tr><th class="n">#</th><th class="name">รายการยา</th><th class="a">${escapeHtml(aLabel)}</th><th class="b">${escapeHtml(bLabel)}</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr>
      <td class="n">${i + 1}</td>
      <td class="name">${escapeHtml(r.name)}</td>
      <td class="a">${escapeHtml(r.a)}</td>
      <td class="b">${escapeHtml(r.b)} ${escapeHtml(r.unit)}</td>
    </tr>`).join('')}</tbody>
  </table>`;

  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>ภาพรวมสำหรับผู้บริหาร</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; color: #14211a; font-size: 11.5pt; }

  .letterhead { display: flex; align-items: center; gap: 4mm; padding-bottom: 3mm; border-bottom: 1pt solid #14211a; }
  .letterhead .crest { flex: none; display: flex; align-items: center; }
  .letterhead .org .h1 { font-size: 14.5pt; font-weight: 700; line-height: 1.3; }
  .letterhead .org .h2 { font-size: 10.5pt; color: #444; line-height: 1.3; }

  .doctitle { text-align: center; font-size: 16.5pt; font-weight: 700; margin: 5mm 0 1mm; letter-spacing: .01em; }
  .docsub { text-align: center; font-size: 10.5pt; color: #555; margin-bottom: 5mm; }

  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-bottom: 6mm; }
  .stat { border: 0.6pt solid #b8c4bd; border-radius: 2mm; padding: 3mm 3mm 2.5mm; background: #f8faf9; }
  .stat .v { font-size: 15pt; font-weight: 700; line-height: 1.15; }
  .stat .l { font-size: 8.8pt; color: #444; margin-top: 1mm; line-height: 1.35; }
  .stat .n { font-size: 8pt; color: #667; margin-top: 0.5mm; }

  .sectitle { font-size: 12pt; font-weight: 700; margin: 6mm 0 2.5mm; padding-top: 4mm; border-top: 0.6pt solid #cdd6d1; }
  .sectitle:first-of-type { border-top: none; padding-top: 0; }

  /* Bug fix (print pagination): break-inside: avoid used to sit on the TABLE itself, not its
     rows — for a table this could actually run to several pages (top-10-by-value/by-usage
     tables can still be long), that forces the whole table to try to fit on one page (or the
     browser just overrides the constraint), instead of the real goal: never split a single
     ROW's own top/bottom halves across a page cut. Moved to the "tr" rule below, same fix as the
     sibling ledger print sheet's table.
     Bug fix (CSS syntax): this comment block itself used to be written with JS-style "//" line
     comments, which CSS does not recognize — "//" is invalid, so the parser treated all of it
     (plus the apostrophe in "ROW's" opening an unterminated string) as a garbage selector
     prelude for the next rule, silently dropping the whole table.rows{...} rule below (width/
     border-collapse/font-size) on the real printed/PDF output. Must be a /* */ block comment. */
  table.rows { width: 100%; border-collapse: collapse; font-size: 10pt; }
  table.rows tr { break-inside: avoid; }
  table.rows th { text-align: left; font-size: 9pt; font-weight: 700; color: #14211a; background: #eef6f6; border: 0.6pt solid #9fb8b8; padding: 1.8mm 2.6mm; }
  table.rows td { padding: 2mm 2.6mm; border: 0.5pt solid #cdd6d1; }
  table.rows tbody tr:nth-child(even) { background: #f8faf9; }
  table.rows .n { width: 7mm; color: #667; text-align: center; }
  table.rows .a, table.rows .b { width: 30mm; text-align: right; font-weight: 600; white-space: nowrap; }

  .foot { display: flex; justify-content: space-between; font-size: 8.5pt; color: #667; margin-top: 6mm; padding-top: 2.5mm; border-top: 0.5pt solid #cdd6d1; }

  @media screen {
    body { background: #eee; padding: 14mm; }
    .sheet { background: #fff; padding: 14mm 12mm; margin: 0 auto; max-width: 210mm; box-shadow: 0 0 0 1px #ddd; }
  }
</style></head>
<body>
  <div class="sheet">
    <div class="letterhead">
      <div class="crest">${crestImgMarkup(56)}</div>
      <div class="org">
        <div class="h1">โรงพยาบาลกรงปินัง</div>
        <div class="h2">ห้องยา ฝ่ายเภสัชกรรม</div>
      </div>
    </div>
    <div class="doctitle">ภาพรวมคลังยาสำหรับผู้บริหาร</div>
    <div class="docsub">${escapeHtml(meta.periodLabel)} · จัดทำเพื่อประกอบวาระการประชุมคณะกรรมการเภสัชกรรมและการบำบัด (PTC) หรือการรายงานต่อผู้บริหาร</div>

    <div class="stats">${statCards}</div>

    <div class="sectitle">รายการยาที่มีมูลค่าคงคลังสูงสุด 10 อันดับแรก</div>
    ${rowsHtml(topValue, 'จำนวนคงเหลือ', 'มูลค่า (บาท)')}

    <div class="sectitle">รายการยาที่มีอัตราการใช้สูงสุด 10 อันดับแรก (ยอดจ่ายในรอบ 30 วัน)</div>
    ${rowsHtml(topUsage, 'จ่าย 30 วัน', 'คงคลัง (วัน)')}

    <div class="foot"><span>จัดทำโดย: ${escapeHtml(meta.printedBy || '—')}</span><span>จัดพิมพ์จากระบบเมื่อวันที่ ${escapeHtml(new Date(now).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }))}</span></div>
  </div>
  <script>window.onload = function () {
    // Bug fix (print timing): window.onload fires once the Google Fonts stylesheet LINK has
    // loaded and the CSSOM is built — it does NOT wait for the @font-face glyph files (Sarabun
    // woff2) referenced inside that stylesheet to actually finish downloading, since font
    // loading is asynchronous and decoupled from the page's own load event. Calling print()
    // right on load could fire while Sarabun is still downloading on a slow/first-load device,
    // silently falling back to the declared fallback font for that print job instead of the
    // intended official Sarabun (the typeface Thai government documents are supposed to use —
    // see this sheet's own comment on that). document.fonts.ready resolves once every font
    // actually used on the page has finished loading; raced against a short timeout in case a
    // browser's Font Loading API support is flaky, so a real failure still prints rather than
    // hanging forever.
    var go = function () { window.print(); };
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

/**
 * A minimal, dependency-free SVG line chart — this app has no charting library, and pulling
 * one in just for a single printed report isn't worth the weight (see usageImport.ts's own
 * note on why `xlsx`, a much smaller ask, is already lazy-loaded). Plain inline SVG prints
 * crisply at any resolution (unlike a canvas snapshot) and needs nothing from the page's own
 * script to render, which matters here since this is a NEW popup window's static HTML string,
 * same as every other sheet in this file.
 */
function trendChartSvg(rows: { label: string; value: number }[], color: string, valueFmt: (n: number) => string): string {
  const width = 700, height = 170, padL = 56, padR = 12, padT = 10, padB = 24;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  if (!rows.length) return '<div style="padding:20px;text-align:center;color:#8a9490;font-size:10.5pt">ไม่มีข้อมูลในช่วงที่เลือก</div>';
  const values = rows.map((r) => r.value);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const x = (i: number) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (v: number) => padT + plotH - ((v - min) / range) * plotH;
  const pathD = rows.map((r, i) => (i === 0 ? 'M' : 'L') + ' ' + x(i).toFixed(1) + ' ' + y(r.value).toFixed(1)).join(' ');
  const dots = rows.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(r.value).toFixed(1)}" r="2" fill="${color}"/>`).join('');
  const gridN = 4;
  let grid = '', yLabels = '';
  for (let g = 0; g <= gridN; g++) {
    const v = min + (range * g) / gridN;
    const gy = y(v);
    grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="#e1e8e4" stroke-width="0.6"/>`;
    yLabels += `<text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" font-size="7.5" fill="#667" text-anchor="end" font-family="Sarabun, sans-serif">${escapeHtml(valueFmt(Math.round(v)))}</text>`;
  }
  // Sparse x labels (at most ~7) — a full 90-day range printed with every date would be
  // unreadable; the underlying data table below the chart still carries every single day.
  const maxXLabels = 7;
  const step = Math.max(1, Math.ceil(rows.length / maxXLabels));
  let xLabels = '';
  rows.forEach((r, i) => {
    if (i % step === 0 || i === rows.length - 1) {
      xLabels += `<text x="${x(i).toFixed(1)}" y="${height - 6}" font-size="7.5" fill="#667" text-anchor="middle" font-family="Sarabun, sans-serif">${escapeHtml(r.label)}</text>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block;width:100%;height:auto">
    ${grid}<path d="${pathD}" fill="none" stroke="${color}" stroke-width="1.6"/>${dots}${yLabels}${xLabels}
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
  const now = new Date();
  const sum = (f: (r: DailyMetrics) => number) => rows.reduce((s, r) => s + f(r), 0);
  const last = rows[rows.length - 1];
  const short = (d: string) => d.slice(5); // "2026-09-22" -> "09-22", plenty for a chart axis
  const stats: { label: string; value: string; note?: string | undefined; tone?: string | undefined }[] = [
    { label: 'มูลค่าคงคลังล่าสุด', value: last ? Math.round(last.totalStockValue).toLocaleString('en-US') + ' บาท' : '—', note: last ? 'ณ ' + last.date : undefined },
    // Bug fix (KPI clarity): same fix as ReportScreen's on-screen tiles — this sums a raw qty
    // across the entire active formulary (tablets + ml + vials + ... all in one number), unlike
    // every other tile here which uses one real, consistent unit. Labeled explicitly so this
    // printed official sheet doesn't read as a real single-unit total.
    { label: 'รับเข้ารวมช่วงนี้ (คละหน่วย)', value: sum((r) => r.receivedQty).toLocaleString('en-US'), note: sum((r) => r.receivedCount).toLocaleString('en-US') + ' ครั้ง' },
    { label: 'จ่ายจริงรวม (HOSxP, คละหน่วย)', value: sum((r) => r.dispensedQty).toLocaleString('en-US') },
    { label: 'par ผิดพลาดล่าสุด', value: last ? last.parErrorCount.toLocaleString('en-US') + ' รายการ' : '—', tone: last && last.parErrorCount > 0 ? '#b3261e' : '#175554' },
    {
      label: 'อัตราขาดสต็อกจริงล่าสุด',
      value: last && last.usedMedCount > 0 ? ((last.stockoutCount / last.usedMedCount) * 100).toFixed(1) + '%' : '—',
      tone: last && last.stockoutCount > 0 ? '#b3261e' : '#175554',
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
  const statCards = stats
    .map((s) => `<div class="stat"><div class="v" style="color:${s.tone || '#14211a'}">${escapeHtml(s.value)}</div><div class="l">${escapeHtml(s.label)}</div>${s.note ? `<div class="n">${escapeHtml(s.note)}</div>` : ''}</div>`)
    .join('');

  const valueChart = trendChartSvg(rows.map((r) => ({ label: short(r.date), value: r.totalStockValue })), '#007371', (n) => n.toLocaleString('en-US'));
  const dispensedChart = trendChartSvg(rows.map((r) => ({ label: short(r.date), value: r.dispensedQty })), '#a15c00', (n) => n.toLocaleString('en-US'));
  const parErrorChart = trendChartSvg(rows.map((r) => ({ label: short(r.date), value: r.parErrorCount })), '#b3261e', (n) => n.toLocaleString('en-US'));

  const tableRows = rows
    .map((r) => `<tr>
      <td>${escapeHtml(r.date)}</td>
      <td class="num">${Math.round(r.totalStockValue).toLocaleString('en-US')}</td>
      <td class="num">${r.receivedQty.toLocaleString('en-US')}</td>
      <td class="num">${r.dispensedQty.toLocaleString('en-US')}</td>
      <td class="num" style="${r.parErrorCount > 0 ? 'color:#b3261e;font-weight:700' : ''}">${r.parErrorCount.toLocaleString('en-US')}</td>
      <td class="num">${r.stockoutCount.toLocaleString('en-US')}</td>
      <td class="num">${r.activeUserCount.toLocaleString('en-US')}</td>
    </tr>`)
    .join('');

  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>รายงานตัวชี้วัดคลังยา</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'Noto Sans Thai', system-ui, -apple-system, sans-serif; margin: 0; color: #14211a; font-size: 11.5pt; }

  .letterhead { display: flex; align-items: center; gap: 4mm; padding-bottom: 3mm; border-bottom: 1pt solid #14211a; }
  .letterhead .crest { flex: none; display: flex; align-items: center; }
  .letterhead .org .h1 { font-size: 14.5pt; font-weight: 700; line-height: 1.3; }
  .letterhead .org .h2 { font-size: 10.5pt; color: #444; line-height: 1.3; }

  .doctitle { text-align: center; font-size: 16.5pt; font-weight: 700; margin: 5mm 0 1mm; letter-spacing: .01em; }
  .docsub { text-align: center; font-size: 10.5pt; color: #555; margin-bottom: 5mm; }

  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin-bottom: 6mm; }
  .stat { border: 0.6pt solid #b8c4bd; border-radius: 2mm; padding: 3mm 3mm 2.5mm; background: #f8faf9; break-inside: avoid; }
  .stat .v { font-size: 14pt; font-weight: 700; line-height: 1.15; }
  .stat .l { font-size: 8.8pt; color: #444; margin-top: 1mm; line-height: 1.35; }
  .stat .n { font-size: 8pt; color: #667; margin-top: 0.5mm; }

  .sectitle { font-size: 12pt; font-weight: 700; margin: 6mm 0 2.5mm; padding-top: 4mm; border-top: 0.6pt solid #cdd6d1; break-after: avoid; }
  .sectitle:first-of-type { border-top: none; padding-top: 0; }
  .chartbox { border: 0.6pt solid #b8c4bd; border-radius: 2mm; padding: 3mm; background: #fff; break-inside: avoid; margin-bottom: 4mm; }

  /* Bug fix (print pagination): this table can carry up to 90 daily rows (a 90-day KPI range)
     — real risk of spanning several pages, but nothing here kept a single row's own top/bottom
     halves from splitting across the page cut. Every other "keep together" block elsewhere in
     this file (.stat, .chartbox) already uses break-inside: avoid; this table's rows never got
     it. <thead> itself already repeats on every printed page natively.
     Bug fix (CSS syntax): same as the sibling exec-summary sheet's table.rows comment above —
     this was written with invalid JS-style "//" comments, which silently dropped the whole
     table.rows{...} rule (width/border-collapse/font-size) below on the real printed output. */
  table.rows { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  table.rows tr { break-inside: avoid; }
  table.rows th { text-align: left; font-size: 8.8pt; font-weight: 700; color: #14211a; background: #eef6f6; border: 0.6pt solid #9fb8b8; padding: 1.8mm 2.4mm; }
  table.rows td { padding: 1.8mm 2.4mm; border: 0.5pt solid #cdd6d1; }
  table.rows tbody tr:nth-child(even) { background: #f8faf9; }
  table.rows .num { text-align: right; }

  .foot { display: flex; justify-content: space-between; font-size: 8.5pt; color: #667; margin-top: 6mm; padding-top: 2.5mm; border-top: 0.5pt solid #cdd6d1; }

  @media screen {
    body { background: #eee; padding: 14mm; }
    .sheet { background: #fff; padding: 14mm 12mm; margin: 0 auto; max-width: 210mm; box-shadow: 0 0 0 1px #ddd; }
  }
</style></head>
<body>
  <div class="sheet">
    <div class="letterhead">
      <div class="crest">${crestImgMarkup(56)}</div>
      <div class="org">
        <div class="h1">โรงพยาบาลกรงปินัง</div>
        <div class="h2">ห้องยา ฝ่ายเภสัชกรรม</div>
      </div>
    </div>
    <div class="doctitle">รายงานตัวชี้วัดคลังยา (KPI Report)</div>
    <div class="docsub">ช่วงวันที่ ${escapeHtml(meta.fromDate)} ถึง ${escapeHtml(meta.toDate)} · ${rows.length} วัน</div>

    <div class="stats">${statCards}</div>

    <div class="sectitle">แนวโน้มมูลค่าคงคลัง (บาท)</div>
    <div class="chartbox">${valueChart}</div>

    <div class="sectitle">แนวโน้มจ่ายจริงรายวัน (ตามไฟล์ HOSxP)</div>
    <div class="chartbox">${dispensedChart}</div>

    <div class="sectitle">แนวโน้ม par ที่ผิดพลาดรายวัน</div>
    <div class="chartbox">${parErrorChart}</div>

    <div class="sectitle">ข้อมูลรายวัน</div>
    <table class="rows">
      <thead><tr><th>วันที่</th><th class="num">มูลค่าคงคลัง</th><th class="num">รับเข้า</th><th class="num">จ่ายจริง</th><th class="num">par ผิด</th><th class="num">ขาดสต็อก</th><th class="num">ผู้ใช้งาน</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>

    <div class="foot"><span>จัดทำโดย: ${escapeHtml(meta.printedBy || '—')}</span><span>จัดพิมพ์จากระบบเมื่อวันที่ ${escapeHtml(now.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }))}</span></div>
  </div>
  <script>window.onload = function () {
    // Bug fix (print timing): window.onload fires once the Google Fonts stylesheet LINK has
    // loaded and the CSSOM is built — it does NOT wait for the @font-face glyph files (Sarabun
    // woff2) referenced inside that stylesheet to actually finish downloading, since font
    // loading is asynchronous and decoupled from the page's own load event. Calling print()
    // right on load could fire while Sarabun is still downloading on a slow/first-load device,
    // silently falling back to the declared fallback font for that print job instead of the
    // intended official Sarabun (the typeface Thai government documents are supposed to use —
    // see this sheet's own comment on that). document.fonts.ready resolves once every font
    // actually used on the page has finished loading; raced against a short timeout in case a
    // browser's Font Loading API support is flaky, so a real failure still prints rather than
    // hanging forever.
    var go = function () { window.print(); };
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

export interface ChaseRow { code?: string | undefined; name: string; unit: string; asked: number; received: number; owed: number; left: number; date: string }
/** "ใบตามของ": what the central warehouse still owes from the printed requisitions, in the requisition's own order, with room for its answer. */
export function printDeliveryChase(rows: ChaseRow[], meta: { printedBy: string }): boolean {
  const e = escapeHtml, n = (v: number) => v.toLocaleString('en-US');
  const when = new Date().toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
  const body = rows.map((r, i) => `<tr><td class="c">${i + 1}</td><td class="c">${e(r.code || '—')}</td><td class="n">${e(r.name)}</td><td class="c">${e(r.date)}</td><td class="r">${n(r.asked)}</td><td class="r">${n(r.received)}</td><td class="r b">${n(r.owed)}</td><td class="c">${e(r.unit)}</td><td class="r">${n(r.left)}</td><td></td></tr>`).join('');
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>ใบติดตามของค้างส่ง</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'TH Sarabun New', sans-serif; font-size: 11pt; color: #111; margin: 0; }
  h1 { font-size: 17pt; margin: 0; } .sub { font-size: 11pt; margin: 2px 0 8px; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th, td { border: 1px solid #555; padding: 4px 5px; vertical-align: middle; } th { background: #eee; font-size: 10pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .c { text-align: center; white-space: nowrap; } .r { text-align: right; white-space: nowrap; } .b { font-weight: 700; } .n { font-weight: 600; } td:last-child { width: 32mm; }
  .sign { display: flex; justify-content: space-between; margin-top: 12mm; font-size: 11pt; }
</style></head><body>
<h1>ใบติดตามของค้างส่งจากคลังใหญ่</h1>
<div class="sub">กลุ่มงานเภสัชกรรม โรงพยาบาลกรงปินัง · ค้าง ${rows.length} รายการ · พิมพ์ ${e(when)} โดย ${e(meta.printedBy)}</div>
<table><thead><tr><th>ที่</th><th>รหัสคลัง</th><th>ชื่อยา</th><th>วันที่ขอ</th><th>ขอ</th><th>ได้แล้ว</th><th>ค้าง</th><th>หน่วย</th><th>คงเหลือ</th><th>คลังตอบ / กำหนดส่ง</th></tr></thead><tbody>${body}</tbody></table>
<div class="sign"><span>ผู้ติดตาม ........................................</span><span>เจ้าหน้าที่คลัง ........................................</span></div>
<script>window.onload = function () { var go = function () { window.print(); }; if (document.fonts && document.fonts.ready) { Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go); } else go(); };</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export interface CountSheetRow { bin: string; name: string; unit: string; packSize?: number | undefined; note?: string | undefined }
/** ใบเดินนับ: the drugs to count, in shelf order, with empty boxes to write in. The app's own number is left out on purpose — someone who sees "30" tends
 * to find 30 — and the sheet says so. */
export function printCountSheet(rows: CountSheetRow[], meta: { place: string; printedBy: string }): boolean {
  const e = escapeHtml;
  const sorted = rows.slice().sort((a, b) => (!a.bin !== !b.bin ? (a.bin ? -1 : 1) : a.bin.localeCompare(b.bin, 'en', { numeric: true }) || a.name.localeCompare(b.name, 'th')));
  const when = new Date().toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
  const body = sorted.map((r, i) => {
    const boxed = !!r.packSize && r.packSize > 1;
    return `<tr><td class="c">${i + 1}</td><td class="bin">${e(r.bin || '—')}</td><td class="n">${e(r.name)}${r.note ? `<small>${e(r.note)}</small>` : ''}</td><td class="c">${boxed ? r.packSize!.toLocaleString('en-US') : '—'}</td><td class="w${boxed ? '' : ' x'}"></td><td class="w"></td><td class="w"></td><td class="c">${e(r.unit)}</td></tr>`;
  }).join('');
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>ใบเดินนับสต็อก</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'TH Sarabun New', sans-serif; font-size: 12pt; color: #111; margin: 0; }
  h1 { font-size: 17pt; margin: 0; } .sub { font-size: 11pt; margin: 2px 0 8px; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th, td { border: 1px solid #555; padding: 5px 6px; vertical-align: middle; } th { background: #eee; font-size: 11pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .c { text-align: center; } .bin { text-align: center; font-weight: 700; white-space: nowrap; } .n { font-weight: 600; } .n small { display: block; font-weight: 400; font-size: 10pt; color: #444; }
  .w { width: 19mm; height: 10mm; } .x { background: repeating-linear-gradient(135deg, #fff 0 4px, #ddd 4px 5px); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sign { display: flex; justify-content: space-between; margin-top: 12mm; font-size: 11pt; }
</style></head><body>
<h1>ใบเดินนับสต็อก — ${e(meta.place)}</h1>
<div class="sub">กลุ่มงานเภสัชกรรม โรงพยาบาลกรงปินัง · ${sorted.length} รายการ เรียงตามชั้น · พิมพ์ ${e(when)} โดย ${e(meta.printedBy)}<br>ไม่แสดงยอดในระบบ เพื่อให้นับจากของจริง · นับแล้วกรอกที่หน้า “นับสต็อก” วันเดียวกัน</div>
<table><thead><tr><th>ที่</th><th>ชั้น</th><th>ชื่อยา</th><th>กล่องละ</th><th>กล่อง</th><th>เศษ</th><th>รวม</th><th>หน่วย</th></tr></thead><tbody>${body}</tbody></table>
<div class="sign"><span>ผู้นับ ........................................</span><span>วันที่/เวลา ........................................</span><span>ผู้กรอกในแอป ........................................</span></div>
<script>window.onload = function () { var go = function () { window.print(); }; if (document.fonts && document.fonts.ready) { Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go); } else { go(); } };</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export interface ReqCheckRow { bin: string; name: string; unit: string; packSize?: number | undefined; code: string; /** null: the app does not keep this drug */ qty: number | null; shelf: boolean; counted: boolean }
/** ใบตรวจนับก่อนเบิก: one requisition category in its paper order with the app's balance beside empty boxes for what is really there. It says in large letters
 * that it is not the requisition, because the two used to be the same sheet. */
export function printRequisitionCheckSheet(rows: ReqCheckRow[], meta: { title: string; printedBy: string }): boolean {
  const e = escapeHtml, n = (v: number) => v.toLocaleString('en-US');
  const when = new Date().toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
  const inBoxes = (r: ReqCheckRow) => (r.qty !== null && r.packSize && r.packSize > 1 && r.qty >= r.packSize ? `<small>${n(Math.floor(r.qty / r.packSize))} กล่อง${r.qty % r.packSize ? ' + ' + n(r.qty % r.packSize) : ''}</small>` : '');
  const body = rows.map((r, i) => `<tr><td class="c">${i + 1}</td><td class="c b">${e(r.bin || '—')}</td><td class="c">${e(r.code || '—')}</td><td class="n">${e(r.name)}${r.shelf ? '<small>ไม่มี substock — นับบนชั้นหน้างาน</small>' : r.qty === null ? '<small>ไม่มีในแอป — นับแล้วเขียนในใบขอเบิกเอง</small>' : ''}</td><td class="c">${r.packSize && r.packSize > 1 ? n(r.packSize) : '—'}</td><td class="r b">${r.qty === null ? '—' : n(r.qty) + ' ' + e(r.unit)}${inBoxes(r)}</td><td class="c">${r.counted ? '✓ นับแล้ว' : '☐'}</td><td class="w"></td></tr>`).join('');
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>ใบตรวจนับก่อนเบิก — ${e(meta.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 portrait; margin: 11mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Sarabun', 'TH Sarabun New', sans-serif; font-size: 10.5pt; color: #111; margin: 0; }
  h1 { font-size: 17pt; margin: 0; } .not { display: inline-block; margin: 3px 0; padding: 2px 10px; border: 2px solid #111; font-weight: 700; } .sub { margin: 2px 0 7px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th, td { border: 1px solid #555; padding: 3px 5px; vertical-align: middle; } th { background: #eee; font-size: 9.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  small { display: block; font-size: 8.5pt; font-weight: 400; color: #444; }
  .c { text-align: center; white-space: nowrap; } .r { text-align: right; white-space: nowrap; } .b { font-weight: 700; } .n { font-weight: 600; } 
</style></head><body>
<h1>ใบตรวจนับก่อนเบิก — ${e(meta.title)}</h1>
<div class="not">ใช้ในห้องยาเท่านั้น ไม่ใช่ใบขอเบิก — ไม่ต้องส่งคลัง</div>
<div class="sub">กลุ่มงานเภสัชกรรม โรงพยาบาลกรงปินัง · ${rows.length} รายการ · พิมพ์ ${e(when)} โดย ${e(meta.printedBy)}<br>ตรงให้ติ๊ก ☐ · ไม่ตรงให้เขียนจำนวนที่นับได้ แล้วแก้ในแอปก่อนออกใบขอเบิก</div>
<table><colgroup><col style="width:9mm"><col style="width:17mm"><col style="width:18mm"><col><col style="width:14mm"><col style="width:28mm"><col style="width:19mm"><col style="width:32mm"></colgroup><thead><tr><th>ที่</th><th>ชั้น</th><th>รหัสยา</th><th>ชื่อยา</th><th>ต่อกล่อง</th><th>ในแอป</th><th>ตรง</th><th>นับได้จริง</th></tr></thead><tbody>${body}</tbody></table>
<script>window.onload = function () { var go = function () { window.print(); }; if (document.fonts && document.fonts.ready) { Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go); } else go(); };</script>
</body></html>`;
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
