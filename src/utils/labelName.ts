/**
 * Shortens a drug's full master-data name down to just "generic name + strength" for the
 * shelf label, where the whole point is reading it in one glance while shelving — everything
 * else on the master-data name (dosage form, route, packaging/container, this hospital's own
 * "PL"/"ยาโครงการ"/"ยาสนับสนุน" formulary/program markers, a brand name tucked in parentheses
 * or — this formulary's own traditional-medicine convention — glued on as a bare "ตรา..."
 * marker with no parens at all) is display noise for that purpose, not something that helps
 * identify the drug or how much of it there is. Trimming it
 * out is also what buys back room for titleSizeStep() to render the remaining name+strength
 * bigger — a shorter effective string naturally lands on an earlier (larger-font) step.
 * Display-only — never touches the underlying Med.name.
 */
// \b is a \w (ASCII word-char) boundary in JS regex, which never matches next to Thai
// script — so the English and Thai word lists need separate patterns, not one combined
// \b(...|...)\b, or the Thai half silently never matches.
//
// Every dosage-form/route/container/administrative-code word gets stripped from ANYWHERE in
// the name (not just the end) — "Amiodarone injection 150 mg/3ml" has "injection" in the
// middle, "MORPHINE - PL 10 mg./ml" has this hospital's "PL" list-code in the middle, and
// neither would be caught by a trailing-only pattern. \b right after the alternation (before
// the optional period) requires a genuine whole-word match — "cap" never matches inside
// "Captopril" — the period is then allowed to follow without re-anchoring on it, since "." is
// already a non-word character and a second \b there behaves inconsistently across engines.
const NOISE_WORDS_EN =
  /\b(?:injection|inj|tablets?|tabs?|capsules?|caps?|cream|ointment|oint|syrup|suspension|susp|solution|sol|drops?|spray|patch|suppository|powder|gel|lotion|elixir|pl|vial|amphule|ampoules?|ampules?|amph?|tube|syringe|bag|bottle|sachet|inhaler|aerosol|cartridge|pen|mouth\s*wash)\b\.?/gi;
// Bug fix: this hospital's traditional-medicine/herbal formulary entries (ยาสมุนไพร — a real,
// actively-carried part of it, not a demo/inactive edge case) carry a manufacturer brand
// marker of their own, e.g. "ประสะจันทน์แดง ตราธนัทเฮิร์บ 500mg. แคปซูล" or, with no space at
// all, "ยาบำรุงโลหิตตราธงทอง 500 mg. แค็บซูล" — same "brand name is display noise, not part of
// what identifies the drug" reasoning the parenthetical-brand-name strip below already applies
// to a Western-style name like "Norepinephrine (Levophed)", just written this formulary's own
// way (a "ตรา" ["brand"] marker glued straight onto the generic name, no parens, no space).
// เพิ่ม "แค็บซูล" (สะกดอีกแบบของ "แคปซูล" ที่พบจริงในข้อมูล), "กระปุก"/"หยด" (หน่วยบรรจุที่ตกหล่น
// จากรายการเดิม), และ "ยาโครงการ"/"ยาสนับสนุน" (ป้ายกำกับยาในโครงการพิเศษ ที่พบทั้งแบบมีวงเล็บ —
// ตัดออกอยู่แล้วจากขั้นตอนตัดวงเล็บ — และแบบไม่มีวงเล็บ ซึ่งขั้นตอนนั้นตัดไม่ถึง)
const BRAND_MARKER_TH = /ตรา\S+/g;
const NOISE_WORDS_TH =
  /(?:เม็ด|แคปซูล|แค็บซูล|ยาฉีด|ฉีด|ครีม|ยาน้ำ|น้ำเชื่อม|ยาพ่น|ผง|เจล|ขี้ผึ้ง|ยาหยอด|ยาทา|ซอง|ขวด|หลอด|แผง|ชุด|กระปุก|หยด|ยาโครงการ|ยาสนับสนุน)/g;
// Formulary admin notes that are not part of the drug's identity ("ยา refer back" = supplied via the referring hospital,
// "เฉพาะราย"/"เตรียมเฉพาะราย" = case-by-case / compounded) and stray typing quotes copied from the source sheet.
const ADMIN_NOTES = /(?:ยา\s*)?refer\s*back|(?:เตรียม)?เฉพาะราย|["“”]|\bnew\b/gi;
// Hospital formulary-control codes typed into the name (DUE = drug use evaluation, NED = non-essential drug): not part of the drug. Case-sensitive so a real word is never hit.
const FORMULARY_CODES = /\b(?:DUE|NED)\b/g;
// "Clotrimazole Troche-อม": "Troche" is kept — it is the form that tells this lozenge apart from the cream / vaginal tablet — but the Thai "อม" ("hold in the
// mouth") only repeats it. It can't go in NOISE_WORDS_TH (that would also hit inside e.g. "หอม"), so it is removed together with the word it follows.
const TROCHE_TH = /(troche)[-\s]*อม/gi;
const TRAILING_PUNCT = /[.,;:\-–]+\s*$/;
const LEADING_PUNCT = /^[.,;:\-–]+\s*/;

// Bug fix (real printed labels, reported): a real chunk of this formulary's master data has the
// strength typed twice in the name itself — e.g. "Manidipine 20 mg 20 mg. เม็ด", "Depakine 200 mg
// 200 mg. เม็ด", "Clonazepam 2 mg 2 mg. เม็ด" (not a one-off — see med_list.csv) — which printed
// on the shelf label exactly as entered, "Manidipine 20 mg 20 mg", reading as if it were a wider/
// different name than "20 mg". Collapses an immediately-repeated "<number> <unit>" run down to
// one: group 1 captures the number+unit without a trailing period (so the same run written with
// vs without one, e.g. "20 mg" then "20 mg.", still counts as a match on the backreference), the
// two independent `\.?`s each allow (but don't require) a period on either occurrence. Covers
// Latin (mg/mcg/g/ml/iu) and Thai (มก./มล./มคก.) unit spellings via the ก-๙ range.
const DOSE_DUP = /(\d+(?:\.\d+)?\s*[a-zA-Zก-๙]+)\.?\s+\1\.?\b/gi;

// Bug fix (reported live, still happening after the DOSE_DUP fix above): a different but
// related real pattern in this formulary's data types the strength TWICE, but not adjacently —
// once glued to the FRONT of the name (before the generic name even starts) and once in its
// normal trailing position — e.g. "25 mg CARVEDILOL - PL 25 mg. เม็ด", "10 mg. AMLODIPINE 10
// mg. เม็ด", "500 mg. FUROSEMIDE tab (Lasix) - PL 500 mg. เม็ด" (see med_list.csv — 5+ real
// rows). DOSE_DUP alone can't catch these: the two occurrences aren't adjacent, they're
// separated by the whole generic name (and sometimes a "- PL" list-code and/or a parenthetical
// brand name too) — by design DOSE_DUP only ever collapses an immediately-repeated run, since a
// genuinely non-adjacent repeat (two independent mentions) must NOT be touched in general. This
// is narrower and safe specifically BECAUSE it only fires when the string starts with a dose —
// a generic drug name is never itself a bare number (see splitTitleForDisplay's own doc comment
// on that same invariant), so a leading "<number> <unit>" is never part of the actual name; it's
// always noise. Strip it whenever the identical dose also appears later in the string (its real,
// canonical position, matching every other formulary entry) — leaves a differently-valued
// leading number/dose (a legitimately different case, if one ever exists) untouched.
// Number and unit captured separately (not as one \s*-joined group) so the lookahead's \1\s*\2
// re-joins them with its OWN flexible \s* — this formulary has at least one real row with a
// stray double space in the leading dose ("40  mg PROPRANOLOL...") that isn't repeated verbatim
// in the trailing "40 mg.", which a single combined capture+backreference would (and initially
// did, when this was first written) fail to match.
const LEADING_DOSE_DUP = /^(\d+(?:\.\d+)?)\s*([a-zA-Zก-๙]+)(?:\.\s*|\s+)(?=.*\b\1\s*\2\.?\b)/i;

/** ALL-CAPS Latin text (common in this formulary, e.g. "MAGNESIUM SULFATE") runs noticeably
 * wider per character than mixed case — weight the length estimate up when a name has no
 * lowercase letter at all, so it doesn't get sized as if it were narrower than it renders. */
function effectiveLength(title: string): number {
  return /[a-z]/.test(title) ? title.length : title.length * 1.15;
}

/** Picks the largest size step (as a 0–7 index, smaller is bigger) that still has a real
 * chance of fitting a shortened drug name on the shelf strip — used to derive both the print
 * pt size and the on-screen preview px size from the same thresholds, so the preview shows
 * what will actually print. The strip title wraps up to 2 lines (see print.ts's
 * -webkit-line-clamp), so this only has to pick a size that keeps a name from truncating
 * across those two lines, not one that crams everything onto a single line.
 *
 * Bug fix: this used to stop at step 5 (a flat 9pt floor for anything over 34 chars) with the
 * title CSS forced to one line — a genuinely long name (common on HIGH ALERT drugs, which
 * tend to carry both a brand name in parentheses and a strength, e.g. "Norepinephrine
 * (Levophed) 1 mg./ml") still overflowed that single line at 9pt and printed truncated with
 * "…", on exactly the drugs where misreading the name on a shelf label matters most. Two more
 * steps (down to 7pt) plus the 2-line wrap give a 60+ character name real room instead of
 * being cut off mid-name. */
export function titleSizeStep(title: string): number {
  const n = effectiveLength(title);
  if (n <= 12) return 0;
  if (n <= 16) return 1;
  if (n <= 20) return 2;
  if (n <= 26) return 3;
  if (n <= 34) return 4;
  if (n <= 46) return 5;
  if (n <= 60) return 6;
  return 7;
}

/** Runs the noise-word strip + dash/whitespace/punctuation cleanup shared by both the normal
 * (parens deleted) and fallback (parens unwrapped) passes below — kept as one function so the
 * two passes can't drift apart on anything but how they treat parentheses. */
function stripNoiseAndClean(s: string): string {
  // "syr"/"sus." only when the strength is already per volume ("5 mg./5ml", "40 mg/0.6 ml") — then the form word repeats what the strength says. Without it
  // (e.g. "Hydroxyzine SYR 10 mg" next to a 10 mg tablet) the form word is what tells the two apart, so it stays.
  if (/\d\s*[a-zA-Zก-๙]+\.?\s*\/\s*[\d.]*\s*ml/i.test(s)) s = s.replace(/\b(?:syr|sus)\b\.?/gi, ' ');
  s = s.replace(TROCHE_TH, '$1');
  s = s.replace(NOISE_WORDS_EN, ' ');
  s = s.replace(NOISE_WORDS_TH, ' ');
  s = s.replace(BRAND_MARKER_TH, ' ');
  s = s.replace(ADMIN_NOTES, ' ');
  s = s.replace(FORMULARY_CODES, ' ');
  s = s.replace(/\s+-\s+/g, ' ');
  s = s.replace(/(\S)-\s+(?=\d)/g, '$1 '); // "Perphenazine- 8 mg" (hyphen left behind once "PL"/"DUE" is removed)
  s = s.replace(/\s\.(?=\s|$)/g, ' '); // a lone "." left where a unit word was ("240 ml . ml")
  s = s.replace(/^ยา\s+(?=[ก-๙])/, 'ยา'); // "ยา ห้าราก" ← "ยาแคปซูลห้าราก" once แคปซูล is gone
  s = s.replace(/\b([A-Za-z]{2,}|ml)\.?\s+\1\b\.?/gi, '$1'); // the same word twice in a row ("ml ml", "MDI MDI")
  s = s.replace(/\s{2,}/g, ' ').trim();
  s = s.replace(TRAILING_PUNCT, '').replace(LEADING_PUNCT, '').trim();
  return dropRepeatedStrength(dropBrandWords(s));
}

/** Brand/trade names this formulary glues next to the generic name ("Acyclovir/Zocovin", "Ciprofloxacin/CIPROCEP", "Hydroxyzine ATARAX",
 * "Lamivudine 3TC", "Lopinavir/Ritonavir Kaletra", "TRIAMCINOLONE ORAL PASTE KENALOG", "CONCON-SALICYLIC ACID"). Same safety rule as
 * KNOWN_BRANDS above: only these exact words are ever removed, only from the name part (before the first digit), and never when nothing else
 * would be left — so a generic name can't be lost. Display only. */
const BRAND_WORDS = ['zocovin', 'ciprocep', 'atarax', 'kaletra', 'kenalog', 'concon', 'tetagam'];
const BRAND_WORD_RE = new RegExp('(^|[\\s/\\-])(?:' + BRAND_WORDS.join('|') + ')(?=$|[\\s/\\-])', 'gi');
function dropBrandWords(s: string): string {
  const idx = s.search(/\d/);
  const namePart = idx < 0 ? s : s.slice(0, idx);
  const rest = idx < 0 ? '' : s.slice(idx);
  const cleaned = namePart.replace(BRAND_WORD_RE, '$1');
  if (cleaned === namePart) return s; // nothing on the brand list — leave the name exactly as it is
  const name = cleaned.replace(/^[\s/\-]+|[\s/\-]+$/g, '').replace(/\s{2,}/g, ' ');
  return /[A-Za-zก-๙]{3}/.test(name) ? (name + (/\s$/.test(namePart) && rest ? ' ' : '') + rest).trim() : s;
}

/** The strength typed twice in a different spelling ("400U/2ml 400 U/2ml", "70% 70 %"): drops the trailing copy when the last tokens, joined, equal the
 * tokens just before them, ignoring spaces, case and dots — DOSE_DUP above only catches an identical "<number> <unit>" pair. */
function dropRepeatedStrength(s: string): string {
  const t = s.split(' ');
  const norm = (a: string[]) => a.join('').toLowerCase().replace(/[.\s]/g, '');
  for (let a = 1; a <= 3; a++) for (let b = 1; b <= 3; b++) {
    if (t.length < a + b + 1) continue;
    const tail = t.slice(t.length - a), before = t.slice(t.length - a - b, t.length - a);
    if (norm(tail) === norm(before) && /\d/.test(norm(tail))) return t.slice(0, t.length - a).join(' ');
  }
  return s;
}

/** Reference font size (px) the auto-fit measurement below renders at before scaling — large
 * enough that canvas sub-pixel rounding doesn't meaningfully skew the measured width. */
const FIT_REFERENCE_PX = 200;

/**
 * Finds the largest font size (px) that renders `text` within `maxWidthPx` on a single line,
 * for the given font weight/family — used to guarantee the shelf-strip title (see print.ts's
 * `.strip .title` and LabelsScreen's matching preview) always ends in one line, per what was
 * asked, instead of the old character-count heuristic (titleSizeStep/TITLE_PT_BY_STEP) that
 * only ever picked from a handful of discrete steps and was calibrated for a name that could
 * wrap onto a *second* line if it ran long — half the usable width once a name has to fit on
 * one line only. A fixed step table recalibrated for one line would still just be a guess
 * about average character width; real names mix narrow lowercase Latin, wide ALL-CAPS Latin,
 * and Thai script in every proportion, so guessing is exactly what causes the "some drug names
 * still don't feel proportioned right" complaint this exists to fix. Measuring the *actual*
 * glyphs with a canvas at a large reference size, then scaling that measured width down to fit,
 * is correct for any string instead of merely usually-close.
 *
 * Returns `maxPx` unscaled for an empty string (nothing to measure), and clamps the result to
 * `minPx` (a name that's too dense to render legibly at any size that fits ends up ellipsis-
 * truncated by the CSS `text-overflow: ellipsis` on the caller's single-line box, rather than
 * shrunk down to unreadable). Falls back to `maxPx` if canvas measurement isn't available at
 * all (e.g. a non-browser test/SSR context) — same as never having auto-fit, not a crash.
 */
export function fitSingleLineFontSizePx(
  text: string,
  maxWidthPx: number,
  maxPx: number,
  minPx: number,
  fontWeight = 800,
  fontFamily = "'Noto Sans Thai', system-ui, -apple-system, sans-serif",
): number {
  const trimmed = text.trim();
  if (!trimmed || maxWidthPx <= 0) return maxPx;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    if (typeof document !== 'undefined') {
      ctx = document.createElement('canvas').getContext('2d');
    }
  } catch {
    ctx = null;
  }
  if (!ctx) return maxPx;
  ctx.font = `${fontWeight} ${FIT_REFERENCE_PX}px ${fontFamily}`;
  const naturalWidth = ctx.measureText(trimmed).width;
  if (naturalWidth <= 0) return maxPx;
  // Bug fix: fitting to exactly maxWidthPx left zero margin — a canvas's advance-width sum
  // (measureText) isn't pixel-identical to how the same browser lays out that text in a real
  // box (hinting/rounding differences of ~1px), so a "perfectly" fitted title routinely came
  // out a hair wider than its box once actually rendered, silently tripping the CSS
  // text-overflow: ellipsis backstop on the caller's box — every title looked truncated,
  // including ones with room to spare. Target 97% of the real width so the fitted size always
  // lands comfortably inside it.
  const fitted = (maxWidthPx * 0.97 / naturalWidth) * FIT_REFERENCE_PX;
  return Math.min(maxPx, Math.max(minPx, fitted));
}

/** One-off names where the master-data entry is too tangled for the general rules (brand + generic + container, a strength typed in two different ways,
 * a stray count). Keyed by the exact master-data name (spaces collapsed, lower case); the value is what the shelf label prints. Only matches the exact
 * spelling — rename the med and it falls back to the general rules, never to a wrong label. */
const LABEL_OVERRIDES: Record<string, string> = {
  'betadine 15 ml - povidone iodine 10 % ขวด (15 ml.)': 'Povidone Iodine 10 % 15 ml',
  'antivenin malayan pit viper (งูกะปะ) . amp 1': 'Antivenin Malayan Pit Viper',
  'vitamin a 25,000 u - vit a - pl 25,000 u. เม็ด': 'vitamin A 25,000 u',
  'poly-oph 5 ml. ขวด ed (5 ml.)': 'POLY-OPH 5 ml',
  'gg guaifenesin 100 mg. 1 ขวด ( 60 ml. )': 'Guaifenesin 100 mg',
  'tetanus immunoglobulin(tig)-tetagam p - pl 250 iu./ml. amphule': 'tetanus Immunoglobulin 250 iu./ml',
  'anoro ellipta inhaler 62.5+25 30 dose/กล่อง': 'Anoro ellipta 62.5+25',
  'lamivudine - 3tc (ยาโครงการ) 150 mg. เม็ด': 'Lamivudine 150 mg',
  'zidovudine - azt (ยาโครงการ) 100 mg. เม็ด': 'Zidovudine 100 mg',
  'mom- milk of magnesia 240 ml . ml. ขวด': 'MILK OF MAGNESIA 240 ml',
  'r den - ethinylestradiol+levonorgestrel 30+150 mcg. แผง': 'ETHINYLESTRADIOL+LEVONORGESTREL 30+150 mcg',
};

/** Misspellings that sit in the master data (and must stay there: HOSxP matching uses those names) but should not be printed on a shelf. Whole-word,
 * case-preserving (ALL-CAPS stays ALL-CAPS, "Capitalised" stays capitalised). Display only. */
const LABEL_TYPOS: [RegExp, string][] = [
  [/\bceftriazone\b/gi, 'ceftriaxone'],
  [/\bethambutal\b/gi, 'ethambutol'],
  [/\bguafenesin\b/gi, 'guaifenesin'],
  [/\bnorethisteron\b/gi, 'norethisterone'],
  [/\bclopidogel\b/gi, 'clopidogrel'],
  [/\bdos\b/g, 'dose'], // "50/250 mcg./dos" (Seretide accuhaler)
  [/\bwhitfield s\b/gi, "whitfield's"],
];
function fixLabelTypos(s: string): string {
  for (const [re, good] of LABEL_TYPOS) {
    s = s.replace(re, (m) => (m === m.toUpperCase() && m.length > 1 ? good.toUpperCase() : m[0] === m[0].toUpperCase() ? good[0].toUpperCase() + good.slice(1) : good));
  }
  return s;
}

/** Last-mile tidy of a finished label: a device word repeated at the end ("Salbutamol MDI 100 mcg./dose MDI"), and a unit with no number left in front of it
 * ("vitamin B complex mg" — the master data never had a strength, so the lonely "mg" says nothing). */
function tidyLabel(s: string): string {
  if (/^.*\bMDI\b.*\sMDI$/i.test(s)) s = s.replace(/\s+MDI$/i, '');
  if (!/\d/.test(s)) s = s.replace(/\s+(?:mg|mcg|g|ml)\.?$/i, '');
  return s.replace(/\s+\.$/, '').replace(/\b(mcg|mg|ml)\.$/i, '$1'); // (no lookbehind: Safari < 16.4)
}

export function shortLabelName(raw: string): string {
  return tidyLabel(fixLabelTypos(shortLabelNameCore(raw)));
}

function shortLabelNameCore(raw: string): string {
  const trimmedRaw = raw.trim();
  if (!trimmedRaw) return trimmedRaw;
  const override = LABEL_OVERRIDES[trimmedRaw.replace(/\s+/g, ' ').toLowerCase()];
  if (override) return override;
  // Strip a leading dose that's also duplicated later in the string (see LEADING_DOSE_DUP's doc
  // comment) before anything else — has to run on the untouched raw string so its lookahead
  // still sees the later occurrence exactly as typed.
  let s = trimmedRaw.replace(LEADING_DOSE_DUP, '');
  // Every parenthetical aside next — a brand name ("(Levophed)"), a packaging note
  // ("(2 mL.)"), whatever's inside — replaced with a space (not deleted outright) so
  // "Name(Brand) 5 mg" doesn't glue into "Name5 mg" once it's gone.
  s = s.replace(/\s*\([^()]*\)\s*/g, ' ');
  // Collapse a strength typed twice in the source name (see DOSE_DUP's doc comment) before the
  // noise-word pass — run it twice since two adjacent dupes only ever overlap pairwise (a global
  // regex can't match two overlapping occurrences in one pass).
  s = s.replace(DOSE_DUP, '$1').replace(DOSE_DUP, '$1');
  // Then every dosage-form/route/packaging/admin-code noise word, wherever it falls, plus
  // dash/whitespace/punctuation cleanup.
  s = stripNoiseAndClean(s);
  // Bug fix: a name whose only digit/strength lives inside parentheses — e.g. "Aspirin (81
  // mg)" — used to come out as bare "Aspirin" once the paren-deletion pass above threw the
  // strength away with it, silently dropping the dose from the printed shelf label (exactly
  // what this function exists to always keep — see the module doc). Detect that: if the raw
  // name had a digit anywhere but the aggressively-stripped result has none left, redo the
  // strip with parentheses only unwrapped (kept, not deleted) so a strength written inside
  // them survives; still runs through the same noise-word/cleanup pass, so a packaging note
  // like "(2 mL.)" is still trimmed down to "2 mL." rather than surviving verbatim.
  if (/\d/.test(trimmedRaw) && !/\d/.test(s)) {
    s = stripNoiseAndClean(trimmedRaw.replace(/[()]/g, ' '));
  }
  // Don't return an empty/near-empty string for a name that's nothing but noise words once
  // trimmed — the original (however long) is still more useful on the shelf than nothing.
  const out = s.length >= 3 ? s : trimmedRaw;
  // Full name first. Only when the full title is long enough that the strip would print it visibly smaller than its
  // neighbours (titleSizeStep ≥ 4, i.e. effective length > ABBREV_ABOVE) fall back to "ABBREV + strength".
  // Generic (drug) name first: a KNOWN brand name glued on with a hyphen is always dropped. Then, only if the result is
  // still long enough to print smaller than the other labels, fall back to "ABBREV + strength".
  const generic = stripKnownBrand(out);
  return effectiveLength(generic) > ABBREV_ABOVE ? abbreviateLongName(generic) : generic;
}

/** Brand names that this formulary glues onto the generic name with a hyphen ("HYDRALAZINE-Apresoline",
 * "levothyroxine-Elthroxin", "Terramycin-Oxytetracycline…"). Only these exact, known brands are ever dropped — a hyphenated
 * part that is not on the list is never guessed at, so the generic name can never be lost by mistake. */
const KNOWN_BRANDS = new Set(['apresoline', 'elthroxin', 'lasix', 'lopid', 'fulcin', 'tanzaril', 'syntocinon', 'ventolin', 'exluton', 'atarax', 'plavix', 'proluton', 'terramycin', 'zocovin', 'ciprocep', 'kaletra']);

/** Drop a known brand part so the generic name leads: "HYDRALAZINE-Apresoline 25 mg" → "HYDRALAZINE 25 mg". */
export function stripKnownBrand(title: string): string {
  const idx = title.search(/\d/);
  const namePart = (idx < 0 ? title : title.slice(0, idx)).trim();
  const rest = idx < 0 ? '' : ' ' + title.slice(idx).trim();
  const m = /^([^-\s][^-]*?)-(\S.*)$/.exec(namePart);
  if (!m) return title;
  const [, a, b] = m;
  const first = a.trim(), second = b.trim();
  if (KNOWN_BRANDS.has(second.toLowerCase().split(/\s+/)[0]) && !KNOWN_BRANDS.has(first.toLowerCase())) return (first + ' ' + second.split(/\s+/).slice(1).join(' ')).trim() + rest;
  if (KNOWN_BRANDS.has(first.toLowerCase()) && second.length >= 3) return second + rest;
  return title;
}

/** Titles whose effective length is above this render at a smaller font step than the usual names (titleSizeStep ≥ 4). */
const ABBREV_ABOVE = 26;

/** True when every letter of `abbr` can be found in `full` (case-insensitive, each letter used at most as often as it
 * occurs) — i.e. `abbr` can be an initialism of `full` ("HCTZ" ← HYDROCHLOROTHIAZIDE, "DMPA" ← Depot MEDROXYPROGESTERONE
 * ACETATE: order is not required because some initialisms add a word the spelled-out name omits). A brand such as
 * CONCON or ZOCOR fails because its letters are not all present. */
function isInitialismOf(abbr: string, full: string): boolean {
  const counts = new Map<string, number>();
  for (const ch of full.toUpperCase().replace(/[^A-Z]/g, '')) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  for (const ch of abbr.toUpperCase()) { const n = counts.get(ch) ?? 0; if (n <= 0) return false; counts.set(ch, n - 1); }
  return true;
}

/** A few formulary names are written "ABBREV-Full spelled-out name <strength>" (HCTZ-HYDROCHLOROTHIAZIDE 25 mg,
 * CPZ-CHLORPROMAZINE 100 mg, DMPA-MEDROXYPROGESTERONE ACETATE 150 mg, ERIG-Rabies Immunoglobulin …). The long spelled-out
 * half forces the auto-fit title to a much smaller font than its neighbours, so the shelf strip looks uneven. Keep just
 * "ABBREV + strength" when it is SAFE to (and shortLabelName only asks for it when the full name would print smaller than the other labels): the prefix is 2–6 ALL-CAPS letters, the spelled-out part is long (≥12 chars),
 * and the prefix really is an initialism of it (letters in order) — so a brand ("CONCON-SALICYLIC ACID…", "GPO-VIR",
 * "Plavix-Clopidogel") is never collapsed into something that hides the active ingredient. Display only. */
export function abbreviateLongName(title: string): string {
  const idx = title.search(/\d/);
  if (idx < 0) return title;
  const namePart = title.slice(0, idx).trim();
  const dose = title.slice(idx).trim();
  const m = /^([A-Z]{2,6})-(\S.*)$/.exec(namePart);
  if (!m) return title;
  const spelled = m[2].trim();
  if (spelled.length < 12 || !isInitialismOf(m[1], spelled)) return title;
  return m[1] + ' ' + dose;
}

/**
 * Splits an already-shortened title into a `name` part that's safe to truncate with an
 * ellipsis when it doesn't fit, and a `dose` part that must never be — see AutoFitTitle
 * (LabelsScreen.tsx) / the `.strip .title` markup (print.ts), which render these as two
 * separate spans: a shrinkable/ellipsis-able name, then the dose appended after it in full,
 * always.
 *
 * Bug fix: the strip title used to be one single-line, single-span box with CSS
 * `text-overflow: ellipsis` — correct for the common case, but for a name too dense to fit
 * even at the smallest font (an immunoglobulin/vaccine name with a long generic name is the
 * recurring real case — see labelName.test.ts), the ellipsis truncates from the END of the
 * string, and shortLabelName() always puts the dose there. The result: the dose/strength —
 * the one thing this label exists to get right — was exactly what silently got eaten,
 * printing something like "150 iu./m…" with the unit cut off, on precisely the drugs where
 * that's most dangerous to misread.
 *
 * Split point: the index of the first digit in the title. A generic drug name is never itself
 * a bare number, so the strength — which always starts with a digit once shortLabelName() has
 * run — is reliably everything from there to the end; the text before it is safe to shrink/
 * truncate. This also happens to solve "use the popular abbreviation for a long name" for
 * free: this formulary's own convention for a few long generic names is "ABBREV-Full spelled-
 * out name" (e.g. "ERIG-Rabies Immunoglobulin", "DMPA-MEDROXYPROGESTERONE ACETATE") — since the
 * abbreviation sits at the START of the name part and an ellipsis truncates from the END, a
 * name that's too long to fit still reads e.g. "ERIG-Rabies Immunoglob…" — the abbreviation
 * survives, only the redundant spelled-out tail is what gets cut.
 */
export function splitTitleForDisplay(title: string): { name: string; dose: string } {
  const idx = title.search(/\d/);
  if (idx < 0) return { name: title, dose: '' };
  return { name: title.slice(0, idx).trim(), dose: title.slice(idx).trim() };
}

/** Narrowest a strip title may be squeezed horizontally (80 %) before its height starts to shrink instead. */
export const MIN_CONDENSE = 0.8;

/**
 * Shelf-strip title sizing. Real request: "อยากได้บรรทัดเดียว โดยที่ฟอนต์ใหญ่ ขนาด 24pt". Measured on the 447 real names (Sarabun ExtraBold, 64 mm of
 * title width) only ~6 % fit one line at 24 pt, so the title is laid out on ONE line at the largest height that works:
 *   1. natural width ≤ box  → full size (`maxPx`), no squeeze;
 *   2. up to 1 / MIN_CONDENSE (1.25×) too wide → keep the full height and squeeze the letters horizontally (scaleX) to fit;
 *   3. wider still → squeeze to MIN_CONDENSE and shrink the height for the rest (never below `minPx`).
 * `fit` is injectable for tests; the print popup repeats this arithmetic with the real font's measured width (see print.ts).
 */
export function planStripTitle(
  text: string, widthPx: number, maxPx: number, minPx: number,
  fit: typeof fitSingleLineFontSizePx = fitSingleLineFontSizePx,
): { px: number; scaleX: number } {
  const fitted = fit(text, widthPx, maxPx, minPx);
  const r = fitted > 0 ? maxPx / fitted : 1; // natural width at maxPx ÷ box width (≥ 1 when it does not fit; fit() floors at minPx)
  if (r <= 1) return { px: maxPx, scaleX: 1 };
  if (r <= 1 / MIN_CONDENSE) return { px: maxPx, scaleX: 1 / r };
  return { px: Math.max(minPx, maxPx / (r * MIN_CONDENSE)), scaleX: MIN_CONDENSE };
}
