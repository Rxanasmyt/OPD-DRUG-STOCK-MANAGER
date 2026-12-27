// One look for every document the app prints (shelf labels aside: they are cut to size). A Thai government form in plain ink: the hospital's crest and name, the
// title in the middle, who printed it and when on the right, a ruled table, places to sign. Greys only, so a black-and-white printer loses nothing; red is kept
// for what must not be missed, and always comes with words. Every page says which document it belongs to and which page it is.
import { HOSPITAL_CREST_DATA_URI } from './crestImage';
import { printFontCss } from './printFont';

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
/** "FR2-3-3/FR-SVC2" may break after the slash only: the browser also broke it inside a code ("FR2-3-3/FR-" + "SVC2"). */
export const shelf = (bin: string): string => (/[-/]/.test(bin) ? bin.split('/').map((x) => `<span class="nw">${escapeHtml(x)}</span>`).join('/<wbr>') : escapeHtml(bin || '—'));
export const num = (v: number | string | null | undefined): string => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('en-US') : escapeHtml(v));

export interface DocSigner { role: string; name?: string | undefined }
export interface Doc {
  title: string;
  /** which one of a series this is (month and round), bold right under the title and at the foot of every page */ series?: string | undefined;
  /** one quiet line under the title */ sub?: string | undefined;
  /** one bold line in a box above the table, for what the reader must not miss */ banner?: string | undefined;
  /** facts beside the title, under the print date and the name */ facts?: string[];
  printedBy?: string | undefined;
  body: string;
  css?: string;
  signers?: DocSigner[];
  /** a named signer has no date line, as on the hospital's requisition */ signCols?: number;
}

const BASE = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Sarabun', 'TH Sarabun New', 'Noto Sans Thai', system-ui, sans-serif; margin: 0; color: #111; font-size: 10pt; line-height: 1.35; font-variant-numeric: tabular-nums; }
  .lh { display: grid; grid-template-columns: 52mm 1fr 52mm; align-items: center; gap: 3mm; padding-bottom: 2mm; border-bottom: 1.2pt solid #111; }
  .lh .org { display: flex; align-items: center; gap: 2mm; } .lh img { height: 11mm; width: auto; display: block; }
  .lh .org b { display: block; white-space: nowrap; font-size: 11pt; line-height: 1.25; } .lh .org span { font-size: 8.5pt; color: #333; }
  .lh .ttl { text-align: center; } .lh h1 { margin: 0 -4mm; font-size: 14.5pt; font-weight: 700; line-height: 1.25; } .lh .ser { display: block; margin: 0.6mm -4mm 0; font-size: 12.5pt; font-weight: 700; line-height: 1.3; }
  .lh .facts { text-align: right; font-size: 8.5pt; line-height: 1.45; color: #222; }
  .dsub { margin: 1.4mm 0 0; text-align: center; font-size: 9pt; color: #333; }
  .dban { margin: 1.8mm 0 0; padding: 1mm 3mm; border: 1pt solid #111; text-align: center; font-size: 10pt; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin-top: 2.2mm; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th, td { border: 0.5pt solid #777; padding: 0.8mm 1.4mm; vertical-align: middle; }
  th { background: #e9e9e9; border-color: #444; font-size: 9pt; font-weight: 700; line-height: 1.2; text-align: center; padding: 1mm 1.2mm; }
  .c { text-align: center; } .r { text-align: right; } .b { font-weight: 700; } .nw { white-space: nowrap; } .no { width: 8mm; text-align: center; color: #444; font-size: 9pt; }
  .nm { font-size: 10.5pt; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; } .s { font-size: 8.5pt; font-weight: 400; color: #333; } .nm div.s { line-height: 1.5; } /* the tone marks of a second line touched the letters above */ .red { color: #a01818; font-weight: 700; }
  .grp { break-after: avoid; } .grp td { background: #f3f3f3; font-weight: 700; border-color: #444; }
  h2 { margin: 4mm 0 0; font-size: 11.5pt; font-weight: 700; break-after: avoid; } h2 + table, h2 + .s + table { margin-top: 1mm; }
  .sg { display: grid; gap: 7mm 12mm; margin-top: 10mm; break-inside: avoid; text-align: center; font-size: 10.5pt; line-height: 1.6; }
  .sg i { display: block; width: 100%; max-width: 60mm; margin: 0 auto 1mm; border-bottom: 1.2pt dotted #111; } .sg small { display: block; font-size: 9.5pt; }
  .sheet { padding: 0 0.25mm; } /* the outer rule of a full-width table was cut in half at the edge of the printable area */
  .sgr { break-before: avoid; } .sgr td { border: 0; padding: 0; font-weight: 400; }
  @media screen { body { background: #e8e8e8; padding: 8mm; } .sheet { background: #fff; padding: 10mm; margin: 0 auto; max-width: 210mm; box-shadow: 0 0 0 1px #ccc; } }
  @media screen and (max-width: 700px) { body { padding: 0; } .sheet { padding: 5mm; } .lh { grid-template-columns: 1fr; } .lh .facts { text-align: center; } .lh .org { justify-content: center; } }
`;

const cssText = (s: string) => s.replace(/[\\"\n<]/g, ' ');

/** The places to sign go into the last table as a row that may not start a page: otherwise a list that just fills its page sent them off to a sheet of their own. */
function withSigners(body: string, sg: string): string {
  const tail = /<\/tbody>\s*<\/table>\s*$/.exec(body);
  const end = tail?.index ?? 0;
  const table = body.slice(body.lastIndexOf('<table', end), end);
  const cols = (/<thead>[\s\S]*?<\/thead>/.exec(table)?.[0].match(/<th[ >]/g) ?? []).length;
  if (!sg || !tail || !cols) return body + sg;
  return body.slice(0, end) + `<tr class="sgr"><td colspan="${cols}">${sg}</td></tr>` + body.slice(end);
}

export function docHtml(d: Doc): string {
  const now = new Date();
  const when = now.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
  const cols = d.signCols ?? Math.min(d.signers?.length ?? 0, 4);
  const named = d.signers?.some((s) => s.name !== undefined);
  const sg = d.signers?.length ? `<div class="sg" style="grid-template-columns:repeat(${cols},1fr)">${d.signers.map((s) => `<div><i></i>( ${s.name?.trim() ? escapeHtml(s.name.trim()) : '&nbsp;'.repeat(cols > 2 ? 30 : 44)} )<br>${escapeHtml(s.role)}${named ? '' : '<small>วันที่ ........ / ........ / ............</small>'}</div>`).join('')}</div>` : '';
  return `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(d.title)}</title>
<style>
${printFontCss()}
  @page { size: A4 portrait; margin: 8mm 8mm 11mm;
    @bottom-left { content: "${cssText(d.title + (d.series ? ' · ' + d.series : ''))}"; font-family: 'Sarabun', sans-serif; font-size: 8.5pt; color: #444; }
    @bottom-right { content: "หน้า " counter(page) " / " counter(pages); font-family: 'Sarabun', sans-serif; font-size: 8.5pt; color: #444; } }
${BASE}${d.css ?? ''}
</style></head>
<body><div class="sheet">
  <div class="lh">
    <div class="org"><img src="${HOSPITAL_CREST_DATA_URI}" alt="ตรารพ.กรงปินัง"><div><b>โรงพยาบาลกรงปินัง</b><span>ห้องยา ฝ่ายเภสัชกรรม</span></div></div>
    <div class="ttl"><h1>${escapeHtml(d.title)}</h1>${d.series ? `<b class="ser">${escapeHtml(d.series)}</b>` : ''}</div>
    <div class="facts">พิมพ์เมื่อ ${escapeHtml(when)} น.<br>ผู้จัดทำ ${escapeHtml(d.printedBy || '—')}${(d.facts ?? []).map((f) => '<br>' + escapeHtml(f)).join('')}</div>
  </div>
  ${d.sub ? `<p class="dsub">${escapeHtml(d.sub)}</p>` : ''}
  ${d.banner ? `<p class="dban">${escapeHtml(d.banner)}</p>` : ''}
  ${withSigners(d.body, sg)}
</div>
<script>window.onload = function () {
  // The web font finishes loading after the page does; printing at once would fall back to another typeface. Never waits longer than 1.5 s.
  var go = function () { window.print(); };
  if (document.fonts && document.fonts.ready) { Promise.race([document.fonts.ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(go, go); } else { go(); }
};</script>
</body></html>`;
}

/** Opens the document in a window of its own, which prints itself. False when the browser blocked the window. */
export function printDoc(d: Doc): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.open();
  win.document.write(docHtml(d));
  win.document.close();
  return true;
}
