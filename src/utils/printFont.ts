// Sarabun, the typeface of every printed form and label, shipped with the app like the screen's fonts (src/fonts.css; npm @fontsource, SIL Open Font License).
// It used to come from Google Fonts: on a slow or blocked network the sheet printed in whatever font the computer had, wider than the columns were made for.
import thai400 from '@fontsource/sarabun/files/sarabun-thai-400-normal.woff2?url';
import thai500 from '@fontsource/sarabun/files/sarabun-thai-500-normal.woff2?url';
import thai600 from '@fontsource/sarabun/files/sarabun-thai-600-normal.woff2?url';
import thai700 from '@fontsource/sarabun/files/sarabun-thai-700-normal.woff2?url';
import thai800 from '@fontsource/sarabun/files/sarabun-thai-800-normal.woff2?url';
import latin400 from '@fontsource/sarabun/files/sarabun-latin-400-normal.woff2?url';
import latin500 from '@fontsource/sarabun/files/sarabun-latin-500-normal.woff2?url';
import latin600 from '@fontsource/sarabun/files/sarabun-latin-600-normal.woff2?url';
import latin700 from '@fontsource/sarabun/files/sarabun-latin-700-normal.woff2?url';
import latin800 from '@fontsource/sarabun/files/sarabun-latin-800-normal.woff2?url';

const THAI = 'U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC';
const LATIN = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const FILES: [number, string, string][] = [[400, thai400, latin400], [500, thai500, latin500], [600, thai600, latin600], [700, thai700, latin700], [800, thai800, latin800]];

/** @font-face rules with full addresses: a print window is an empty page of its own, so nothing in it may be relative. */
export function printFontCss(): string {
  const at = (u: string) => new URL(u, window.location.href).href;
  const face = (weight: number, u: string, range: string) => `@font-face { font-family: 'Sarabun'; font-style: normal; font-weight: ${weight}; font-display: swap; src: url('${at(u)}') format('woff2'); unicode-range: ${range}; }`;
  return FILES.map(([w, t, l]) => face(w, t, THAI) + '\n' + face(w, l, LATIN)).join('\n');
}
