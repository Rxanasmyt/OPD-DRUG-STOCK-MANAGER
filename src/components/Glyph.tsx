// The app's own icon set: one 24-unit grid, one stroke weight, a soft tint of the same colour behind the line ("duotone").
// Why not emoji: every phone/tablet draws its own emoji, in its own colours, so the tab bar and menus looked like they came from different
// apps and could not follow the theme or the หน้างาน = teal / substock = amber language. An SVG takes `currentColor`, so it does both.
//
// Call sites keep passing the emoji they always did (`<Glyph e="📦" />`): it stays readable in code, and an emoji with no drawing here
// (e.g. the drug-category pictures) is simply shown as text, never as a blank.
import type { ReactNode } from 'react';

// `fill` = the tinted area, `line` = the strokes on top of it.
interface Drawing { fill?: ReactNode; line: ReactNode }
const p = (d: string) => <path d={d} />;
const HOME = 'M4 11.3 12 4.2l8 7.1V19a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19z';
const BOX = 'M12 3.4 20 7.6v8.8l-8 4.2-8-4.2V7.6z';
const DOC = 'M6.1 3.4h7.7l4.7 4.7v10.8a1.7 1.7 0 0 1-1.7 1.7H6.1a1.7 1.7 0 0 1-1.7-1.7V5.1a1.7 1.7 0 0 1 1.7-1.7z';
const BOARD = 'M8.4 5H6.6A1.6 1.6 0 0 0 5 6.6v12.3a1.6 1.6 0 0 0 1.6 1.6h10.8a1.6 1.6 0 0 0 1.6-1.6V6.6A1.6 1.6 0 0 0 17.4 5h-1.8';
const CLIP = 'M9.4 3.4h5.2a1 1 0 0 1 1 1v1.3a1 1 0 0 1-1 1H9.4a1 1 0 0 1-1-1V4.4a1 1 0 0 1 1-1z';
const SHIELD = 'M12 3.4l7.2 2.6v5.4c0 4.5-3 7.8-7.2 9.2-4.2-1.4-7.2-4.7-7.2-9.2V6z';
const TRI = 'M10.6 4.6 3.4 17.3a1.6 1.6 0 0 0 1.4 2.4h14.4a1.6 1.6 0 0 0 1.4-2.4L13.4 4.6a1.6 1.6 0 0 0-2.8 0z';
const FLASK = 'M10.2 3.6v6L5 18.2a1.6 1.6 0 0 0 1.4 2.4h11.2a1.6 1.6 0 0 0 1.4-2.4l-5.2-8.6v-6';
const RECEIPT = 'M5.8 3.4h12.4v17.2l-2.1-1.5-2 1.5-2.1-1.5-2.1 1.5-2-1.5-2.1 1.5z';
const TAG = 'M4 5.2A1.2 1.2 0 0 1 5.2 4h6.4l8 8a1.7 1.7 0 0 1 0 2.4l-5.2 5.2a1.7 1.7 0 0 1-2.4 0l-8-8z';
const BOOK = 'M12 6.4C10.3 4.9 7.7 4.4 4 4.6v13.2c3.7-.2 6.3.3 8 1.8 1.7-1.5 4.3-2 8-1.8V4.6c-3.7-.2-6.3.3-8 1.8z';
const BIN = 'M6 7.2h12l-.8 11.9a1.6 1.6 0 0 1-1.6 1.5H8.4a1.6 1.6 0 0 1-1.6-1.5z';

export const DRAWINGS = {
  home: { fill: p(HOME), line: <>{p(HOME)}{p('M9.4 20.4v-5a1.1 1.1 0 0 1 1.1-1.1h3a1.1 1.1 0 0 1 1.1 1.1v5')}</> },
  // เติมหน้างาน: something dropping onto the shelf
  refill: { fill: p('M4 14.4h16v6.2H4z'), line: <>{p('M4 4v16.6M20 4v16.6M4 14.4h16M4 20h16')}{p('M12 3.6v7M8.9 7.8 12 10.9l3.1-3.1')}</> },
  shelf: { fill: p('M7 9.4h3.8v4.4H7zM13 8.2h4.2v5.6H13z'), line: <>{p('M4 4v16.6M20 4v16.6M4 13.8h16M4 20h16')}{p('M7 13.6V9.4h3.8v4.2M13 13.6V8.2h4.2v5.4')}</> },
  // นำเข้า HOSxP: a file coming in
  import: { fill: p(DOC), line: <>{p(DOC)}{p('M13.6 3.6v4.7h4.7M11.4 10.6v6M8.9 14.2l2.5 2.5 2.5-2.5')}</> },
  box: { fill: p('M4 7.6l8 4.2v8.8l-8-4.2z'), line: <>{p(BOX)}{p('M4.2 7.7 12 11.8l7.8-4.1M12 11.8v8.6M8 5.5l8 4.2')}</> },
  apps: { fill: <><rect x="4" y="4" width="6.6" height="6.6" rx="1.9" /><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.9" /></>, line: <><rect x="4" y="4" width="6.6" height="6.6" rx="1.9" /><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.9" /><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.9" /><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.9" /></> },
  back: { line: p('M19.4 12H5M11 5.8 4.8 12l6.2 6.2') },
  scan: { line: <>{p('M4 8.2V5.7A1.7 1.7 0 0 1 5.7 4h2.5M15.8 4h2.5A1.7 1.7 0 0 1 20 5.7v2.5M20 15.8v2.5a1.7 1.7 0 0 1-1.7 1.7h-2.5M8.2 20H5.7A1.7 1.7 0 0 1 4 18.3v-2.5')}{p('M8.4 8.4h2.8v2.8H8.4zM15.4 8.4v2.8M8.6 15.4h2.6M14.2 14.2h1.3v1.3')}</> },
  sun: { fill: <circle cx="12" cy="12" r="4" />, line: <><circle cx="12" cy="12" r="4" />{p('M12 3.4v1.8M12 18.8v1.8M3.4 12h1.8M18.8 12h1.8M5.9 5.9l1.3 1.3M16.8 16.8l1.3 1.3M18.1 5.9l-1.3 1.3M7.2 16.8l-1.3 1.3')}</> },
  moon: { fill: p('M20.2 14.4A8.4 8.4 0 1 1 9.6 3.8a6.8 6.8 0 0 0 10.6 10.6z'), line: p('M20.2 14.4A8.4 8.4 0 1 1 9.6 3.8a6.8 6.8 0 0 0 10.6 10.6z') },
  bin: { fill: p(BIN), line: <>{p(BIN)}{p('M4.2 7.2h15.6M9 7V5.2A1.6 1.6 0 0 1 10.6 3.6h2.8A1.6 1.6 0 0 1 15 5.2V7M10.2 11v5.8M13.8 11v5.8')}</> },
  count: { fill: p(BOARD + 'z'), line: <>{p(BOARD)}{p(CLIP)}{p('M8.6 13.4l2.3 2.3 4.6-4.8')}</> },
  list: { fill: p(BOARD + 'z'), line: <>{p(BOARD)}{p(CLIP)}{p('M8.8 11h6.4M8.8 15h4.2')}</> },
  pill: { fill: <rect x="3" y="7.9" width="18" height="8.2" rx="4.1" transform="rotate(45 12 12)" />, line: <><rect x="3" y="7.9" width="18" height="8.2" rx="4.1" transform="rotate(45 12 12)" />{p('M14.9 9.1 9.1 14.9')}</> },
  tablet: { fill: <circle cx="12" cy="12" r="7.6" />, line: <><circle cx="12" cy="12" r="7.6" />{p('M6.8 12h10.4')}</> },
  coin: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M12 6.6v10.8M9.6 8.4h3.6a1.8 1.8 0 0 1 0 3.6H9.6zM9.6 12h4a1.8 1.8 0 0 1 0 3.6h-4z')}</> },
  trend: { line: <>{p('M4 17.2l5.4-5.4 3.6 3.6 6.8-7')}{p('M15 8.2h5v5')}</> },
  chart: { fill: <><rect x="4" y="12" width="4" height="8.4" rx="1.2" /><rect x="10" y="4" width="4" height="16.4" rx="1.2" /><rect x="16" y="8.6" width="4" height="11.8" rx="1.2" /></>, line: <><rect x="4" y="12" width="4" height="8.4" rx="1.2" /><rect x="10" y="4" width="4" height="16.4" rx="1.2" /><rect x="16" y="8.6" width="4" height="11.8" rx="1.2" /></> },
  card: { fill: <rect x="4" y="4" width="16" height="16.4" rx="2" />, line: <><rect x="4" y="4" width="16" height="16.4" rx="2" />{p('M4.2 8.8h15.6M9.4 8.8v11.4M12.4 12.6h4.4M12.4 16.2h4.4')}</> },
  shield: { fill: p(SHIELD), line: <>{p(SHIELD)}{p('M8.8 12l2.3 2.3 4.2-4.4')}</> },
  giveback: { line: p('M8.8 14.2 4.4 9.8l4.4-4.4M4.6 9.8h9.8a5.4 5.4 0 0 1 0 10.8h-3.8') },
  alert: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M12 7.6v5.2M12 16.2v.1')}</> },
  siren: { fill: p('M7 16.6v-4a5 5 0 0 1 10 0v4z'), line: <>{p('M7 16.6v-4a5 5 0 0 1 10 0v4M5 20.4h14M6 16.6h12v3.6H6zM12 3.4v1.4M4.6 6.4l1.1.9M19.4 6.4l-1.1.9')}</> },
  zero: { fill: <rect x="4" y="4" width="16" height="16" rx="4" />, line: <><rect x="4" y="4" width="16" height="16" rx="4" /><ellipse cx="12" cy="12" rx="2.7" ry="4" /></> },
  receipt: { fill: p(RECEIPT), line: <>{p(RECEIPT)}{p('M9 8.4h6M9 12.2h6')}</> },
  inbox: { fill: p('M4 13.4h4.6l1.5 2.5h3.8l1.5-2.5H20v5a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18.4z'), line: <>{p('M4 13.4h4.6l1.5 2.5h3.8l1.5-2.5H20v5a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18.4z')}{p('M12 3.6v6.8M8.9 7.6 12 10.7l3.1-3.1')}</> },
  truck: { fill: p('M3 6.4h11v10H3z'), line: <>{p('M5.4 16.4H3v-10h11v10H9.6M14 9.8h3.7l3.3 3.4v3.2h-1.4M14 16.4h1.4')}<circle cx="7.5" cy="17" r="2.1" /><circle cx="17.5" cy="17" r="2.1" /></> },
  calendar: { fill: <rect x="4" y="5.2" width="16" height="15.2" rx="2" />, line: <><rect x="4" y="5.2" width="16" height="15.2" rx="2" />{p('M4.2 10h15.6M8.4 3.4v3.4M15.6 3.4v3.4M8.4 14h.1M12 14h.1M15.6 14h.1M8.4 17h.1M12 17h.1')}</> },
  low: { line: p('M12 3.8v10.8M7.4 10.2l4.6 4.6 4.6-4.6M5 20h14') },
  hourglass: { fill: p('M8 20.4v-3.2c0-2.4 4-3.2 4-5.2 0 2 4 2.8 4 5.2v3.2z'), line: p('M6.6 3.6h10.8M6.6 20.4h10.8M8 3.6v3.2c0 2.4 4 3.2 4 5.2s-4 2.8-4 5.2v3.2M16 3.6v3.2c0 2.4-4 3.2-4 5.2s4 2.8 4 5.2v3.2') },
  bulb: { fill: p('M8.4 14.4a6 6 0 1 1 7.2 0c-.7.6-.9 1.3-.9 3.1H9.3c0-1.8-.2-2.5-.9-3.1z'), line: p('M9.3 17.5c0-1.8-.2-2.5-.9-3.1a6 6 0 1 1 7.2 0c-.7.6-.9 1.3-.9 3.1zM10.2 20.6h3.6') },
  history: { fill: <circle cx="12.2" cy="12" r="8" />, line: p('M4.2 12a8 8 0 1 0 2.4-5.7L4.2 8.6M4.2 4.2v4.4h4.4M12.2 7.8V12l3 1.8') },
  cycle: { line: p('M20 11a8 8 0 0 0-14-4L4 9M4 4.6V9h4.4M4 13a8 8 0 0 0 14 4l2-2M20 19.4V15h-4.4') },
  spark: { fill: p('M11 4.4l1.9 5.1 5.1 1.9-5.1 1.9L11 18.4l-1.9-5.1L4 11.4l5.1-1.9z'), line: <>{p('M11 4.4l1.9 5.1 5.1 1.9-5.1 1.9L11 18.4l-1.9-5.1L4 11.4l5.1-1.9z')}{p('M18.6 16.4v4M16.6 18.4h4M18.4 4v2.6M17.1 5.3h2.6')}</> },
  warn: { fill: p(TRI), line: <>{p(TRI)}{p('M12 9.4v4.2M12 16.6v.1')}</> },
  flask: { fill: p('M7.6 14.4h8.8l2.6 4.2a1.4 1.4 0 0 1-1.4 2H6.4a1.4 1.4 0 0 1-1.4-2z'), line: <>{p(FLASK)}{p('M9 3.6h6M7.8 14.4h8.4')}</> },
  tag: { fill: p(TAG), line: <>{p(TAG)}<circle cx="8.2" cy="8.2" r="1.2" /></> },
  search: { fill: <circle cx="10.8" cy="10.8" r="6.4" />, line: <><circle cx="10.8" cy="10.8" r="6.4" />{p('M15.6 15.6 20.2 20.2')}</> },
  filter: { fill: <><circle cx="15" cy="7" r="2.2" /><circle cx="8.6" cy="12.2" r="2.2" /><circle cx="13.6" cy="17.4" r="2.2" /></>, line: <>{p('M4 7h8.8M17.2 7H20M4 12.2h2.4M10.8 12.2H20M4 17.4h7.4M15.8 17.4H20')}<circle cx="15" cy="7" r="2.2" /><circle cx="8.6" cy="12.2" r="2.2" /><circle cx="13.6" cy="17.4" r="2.2" /></> },
  bolt: { fill: p('M13 3.4 5 13.6h6l-1 7 8-10.2h-6z'), line: p('M13 3.4 5 13.6h6l-1 7 8-10.2h-6z') },
  wind: { line: p('M3.4 9h10.2a2.6 2.6 0 1 0-2.5-3.3M3.4 13h14.4a2.8 2.8 0 1 1-2.7 3.6M3.4 17h7.4') },
  ear: { line: p('M7.4 10.4a4.8 4.8 0 1 1 9.6 0c0 3.6-3.4 4.2-3.4 7.2a2.9 2.9 0 0 1-5.4 1.4M10 10.4a2.2 2.2 0 1 1 4.2.9c-.6 1-1.9 1.2-1.9 2.6') },
  brush: { fill: p('M5 19.6c.2-3.2 1.2-5 3.6-5a2.6 2.6 0 0 1 2.4 2.8c0 2-2.4 2.6-6 2.2z'), line: p('M5 19.6c.2-3.2 1.2-5 3.6-5a2.6 2.6 0 0 1 2.4 2.8c0 2-2.4 2.6-6 2.2zM10.4 15 19 5.6M13 17.2 20.4 7') },
  stetho: { line: <>{p('M6 3.8H4.6v5a4.4 4.4 0 0 0 8.8 0v-5H12M9 13.4v2.2a4.6 4.6 0 0 0 9.2 0v-2')}<circle cx="18.2" cy="11.4" r="2.1" /></> },
  basket: { fill: p('M4.4 10h15.2l-1.5 8.9a1.6 1.6 0 0 1-1.6 1.4H7.5a1.6 1.6 0 0 1-1.6-1.4z'), line: <>{p('M3.4 10h17.2M4.6 10.2l1.3 8.7a1.6 1.6 0 0 0 1.6 1.4h9a1.6 1.6 0 0 0 1.6-1.4l1.3-8.7M8.2 9.8 11 4M15.8 9.8 13 4M10 13.6v3.2M14 13.6v3.2')}</> },
  user: { fill: <circle cx="12" cy="8.2" r="4" />, line: <><circle cx="12" cy="8.2" r="4" />{p('M4.8 20.2c.6-3.9 3.4-6 7.2-6s6.6 2.1 7.2 6')}</> },
  users: { fill: <circle cx="9.2" cy="8.4" r="3.6" />, line: <><circle cx="9.2" cy="8.4" r="3.6" />{p('M3 19.8c.5-3.6 2.9-5.4 6.2-5.4s5.7 1.8 6.2 5.4M15.4 5.2a3.4 3.4 0 0 1 0 6.4M17.4 14.8c2 .7 3.2 2.4 3.6 5')}</> },
  ok: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M8.2 12.3l2.6 2.6 5-5.2')}</> },
  book: { fill: p(BOOK), line: <>{p(BOOK)}{p('M12 6.4v13')}</> },
  clip: { line: p('M19.4 11.2l-7.6 7.6a4.6 4.6 0 0 1-6.5-6.5L13 4.6a3.1 3.1 0 0 1 4.4 4.4l-7.6 7.6a1.5 1.5 0 0 1-2.2-2.2l6.8-6.7') },
  printer: { fill: <rect x="3.6" y="9" width="16.8" height="8" rx="1.8" />, line: <><path d="M7 17H5.4a1.8 1.8 0 0 1-1.8-1.8v-4.4A1.8 1.8 0 0 1 5.4 9h13.2a1.8 1.8 0 0 1 1.8 1.8v4.4a1.8 1.8 0 0 1-1.8 1.8H17" />{p('M7 9V3.8h10V9M7 14h10v6.2H7zM17 11.8v.1')}</> },
  bell: { fill: p('M6 16.6V11a6 6 0 0 1 12 0v5.6z'), line: p('M6 16.6V11a6 6 0 0 1 12 0v5.6l1.4 1.4H4.6zM10 20.6h4') },
  lock: { fill: <rect x="5" y="10.6" width="14" height="9.8" rx="2" />, line: <><rect x="5" y="10.6" width="14" height="9.8" rx="2" />{p('M8 10.4V8a4 4 0 0 1 8 0v2.4M12 14.4v2.2')}</> },
  key: { fill: <circle cx="8.2" cy="15.8" r="4.2" />, line: <><circle cx="8.2" cy="15.8" r="4.2" />{p('M11.2 12.8 19.6 4.4M16 8l2.8 2.8M13.4 10.6l1.8 1.8')}</> },
  scale: { fill: p('M3.4 13.6h6.4a3.2 3.2 0 0 1-6.4 0zM14.2 13.6h6.4a3.2 3.2 0 0 1-6.4 0z'), line: p('M12 4v16.4M8 20.4h8M5 7h14M6.6 7l-3.2 6.6a3.2 3.2 0 0 0 6.4 0zM17.4 7l-3.2 6.6a3.2 3.2 0 0 0 6.4 0z') },
  building: { fill: p('M5 20.4V5.4A1.6 1.6 0 0 1 6.6 3.8h6.8A1.6 1.6 0 0 1 15 5.4v15z'), line: p('M3.4 20.4h17.2M5 20.4V5.4A1.6 1.6 0 0 1 6.6 3.8h6.8A1.6 1.6 0 0 1 15 5.4v15M15 10h2.6A1.6 1.6 0 0 1 19.2 11.6v8.8M8.4 8h.1M11.5 8h.1M8.4 11.6h.1M11.5 11.6h.1M8.6 20.2v-3.6h2.8v3.6') },
  idcard: { fill: <rect x="3.4" y="5.4" width="17.2" height="13.4" rx="2" />, line: <><rect x="3.4" y="5.4" width="17.2" height="13.4" rx="2" /><circle cx="8.8" cy="10.8" r="1.9" />{p('M5.9 16c.4-1.6 1.4-2.4 2.9-2.4s2.5.8 2.9 2.4M14.4 10h3.4M14.4 13.6h3.4')}</> },
  up: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M12 16.2V8M8.6 11.2 12 7.8l3.4 3.4')}</> },
  help: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M9.6 9.6a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.9-1.2 1.8M12 16.6v.1')}</> },
  compass: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M15.6 8.4l-2.2 5-5 2.2 2.2-5z')}</> },
  rocket: { fill: p('M9 15c-.4-5 2.4-9.6 9.8-10.8C19.6 11.6 15 15.4 9 15z'), line: <>{p('M9 15c-.4-5 2.4-9.6 10-11 .8 7.6-4 11.4-10 11z')}{p('M9.2 10.4H6L4 13.6l4.6.6M13.6 14.8V18l-3.2 2-.6-4.6M5.4 16.4c-1 .8-1.4 2-1.4 3.6 1.6 0 2.8-.4 3.6-1.4')}<circle cx="14.4" cy="8.8" r="1.3" /></> },
  video: { fill: <rect x="3" y="6.4" width="12.4" height="11.2" rx="2.4" />, line: <><rect x="3" y="6.4" width="12.4" height="11.2" rx="2.4" />{p('M15.4 10.6 21 7.4v9.2l-5.6-3.2')}</> },
  camera: { fill: <circle cx="12" cy="13" r="3.6" />, line: <>{p('M8.4 6.6 9.8 4.4h4.4l1.4 2.2h2.8A1.8 1.8 0 0 1 20.2 8.4v9.2a1.8 1.8 0 0 1-1.8 1.8H5.6a1.8 1.8 0 0 1-1.8-1.8V8.4a1.8 1.8 0 0 1 1.8-1.8z')}<circle cx="12" cy="13" r="3.6" /></> },
  info: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M12 11.4v5M12 7.7v.1')}</> },
  send: { fill: p('M20.4 3.8 3.6 10.4l6.2 3.4z'), line: p('M20.4 3.8 3.6 10.4l6.2 3.4 3.6 6.6zM20.4 3.8 9.8 13.8') },
  pencil: { fill: p('M4.4 19.6l1-4L15.8 5.2l3 3L8.4 18.6z'), line: p('M4.4 19.6l1-4L15.6 5.4a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L8.4 18.6zM13.8 7.2l3 3') },
  link: { line: p('M10 14a4 4 0 0 0 5.8.2l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.8-.2l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2') },
  pause: { fill: <circle cx="12" cy="12" r="8.4" />, line: <><circle cx="12" cy="12" r="8.4" />{p('M10 9v6M14 9v6')}</> },
  snow: { line: p('M12 3.6v16.8M4.8 7.8l14.4 8.4M19.2 7.8 4.8 16.2M9.8 5.2 12 7.2l2.2-2M9.8 18.8l2.2-2 2.2 2M4.8 11l2.8-1.2-.4-3M19.2 13l-2.8 1.2.4 3M19.2 11l-2.8-1.2.4-3M4.8 13l2.8 1.2-.4 3') },
  trophy: { fill: p('M8 4h8v5.4a4 4 0 0 1-8 0z'), line: p('M8 4h8v5.4a4 4 0 0 1-8 0zM8 5.6H4.8c0 3 1.1 4.8 3.4 5.2M16 5.6h3.2c0 3-1.1 4.8-3.4 5.2M12 13.4v3.4M8.6 20.2h6.8M10 20c0-2 .6-3.2 2-3.2s2 1.2 2 3.2') },
  syringe: { fill: p('M8.6 10.2l5.2 5.2-4 4H4.6v-5.2z'), line: p('M15.4 3.8l4.8 4.8M17.8 6.2l-3.4 3.4M11 6.8l6.2 6.2M12.4 8.2l-7.8 7.6v3.6h3.6l7.8-7.8M4.6 19.4l-1.2 1.2M10.6 11.8l1.6 1.6') },
  bottle: { fill: p('M7 12.6h10v6.2a1.7 1.7 0 0 1-1.7 1.7H8.7A1.7 1.7 0 0 1 7 18.8z'), line: p('M9.6 3.6h4.8v3.2H9.6zM9.6 6.8c0 1.8-2.6 2.2-2.6 4.6v7.4a1.7 1.7 0 0 0 1.7 1.7h6.6a1.7 1.7 0 0 0 1.7-1.7v-7.4c0-2.4-2.6-2.8-2.6-4.6M7 12.6h10M12 14.8v3.4M10.3 16.5h3.4') },
  puzzle: { fill: <rect x="4" y="8" width="12" height="12" rx="2" />, line: p('M10 8V6.4a2 2 0 1 1 4 0V8h2.4A1.6 1.6 0 0 1 18 9.6V12h.6a2 2 0 1 1 0 4H18v2.4a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 18.4V9.6A1.6 1.6 0 0 1 5.6 8z') },
  eye: { fill: <circle cx="12" cy="12" r="3" />, line: <>{p('M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12z')}<circle cx="12" cy="12" r="3" /></> },
  eyeoff: { line: <>{p('M5.6 7.6C3.8 9.4 2.8 12 2.8 12S6 18.2 12 18.2c1.7 0 3.1-.5 4.4-1.2M9.8 6c.7-.1 1.4-.2 2.2-.2 6 0 9.2 6.2 9.2 6.2s-.8 1.6-2.4 3.2M9.9 9.9a3 3 0 0 0 4.2 4.2M4 4l16 16')}</> },
  exit: { fill: p('M5.6 3.8h6.8v16.4H5.6A1.6 1.6 0 0 1 4 18.6V5.4a1.6 1.6 0 0 1 1.6-1.6z'), line: p('M12.4 3.8H5.6A1.6 1.6 0 0 0 4 5.4v13.2a1.6 1.6 0 0 0 1.6 1.6h6.8M9.4 12h10.8M16.4 8.2l3.8 3.8-3.8 3.8') },
} satisfies Record<string, Drawing>;

export type GlyphName = keyof typeof DRAWINGS;

/** Emoji used across the app → the drawing that stands for it. */
export const EMOJI_GLYPH: Record<string, GlyphName> = {
  '🏠': 'home', '🔄': 'refill', '🏥': 'shelf', '🔃': 'import', '📦': 'box', '⚙': 'apps', '▣': 'scan', '☀': 'sun', '☾': 'moon',
  '🗑': 'bin', '🔢': 'count', '📋': 'list', '💊': 'pill', '💰': 'coin', '📈': 'trend', '📊': 'chart', '🗂': 'card', '📒': 'card', '📇': 'card',
  '🛡': 'shield', '↩': 'giveback', '🔴': 'alert', '🚨': 'siren', '0⃣': 'zero', '🧾': 'receipt', '📥': 'inbox', '📭': 'truck', '🚚': 'truck',
  '🗓': 'calendar', '📅': 'calendar', '🔻': 'low', '⏳': 'hourglass', '💡': 'bulb', '📜': 'history', '🕘': 'history', '🔁': 'cycle',
  '🧠': 'spark', '⚠': 'warn', '🧪': 'flask', '🏷': 'tag', '🔍': 'search', '🛒': 'basket', '🧺': 'basket', '👤': 'user', '🧑‍⚕': 'user', '👥': 'users',
  '✅': 'ok', '📖': 'book', '📎': 'clip', '🖨': 'printer', '🔔': 'bell', '🔒': 'lock', '🔑': 'key', '⚖': 'scale', '🏢': 'building', '🪪': 'idcard',
  '⬆': 'up', '❓': 'help', '🧭': 'compass', '🚀': 'rocket', '⏰': 'bell', '📹': 'video', '📷': 'camera', 'ℹ': 'info', '📨': 'send', '✏': 'pencil', '🔗': 'link', '⏸': 'pause', '🧊': 'snow',
  '🏆': 'trophy', '💉': 'syringe', '🧴': 'bottle', '🧩': 'puzzle', '⬇': 'low', '🔎': 'search', '📉': 'trend', '⏱': 'history', '🕒': 'history', '📐': 'scale', '⚡': 'bolt', '🩺': 'stetho', '🌬': 'wind', '👂': 'ear', '🖌': 'brush', '👁': 'eye', '📝': 'pencil', '✍': 'pencil',
};

/** The drawing for an emoji or a drawing name, or null when there is none (the caller then shows the text itself). */
export function glyphFor(e: string): GlyphName | null {
  const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  if (own(DRAWINGS, e)) return e as GlyphName;
  const bare = e.replace(/\uFE0F/g, '');
  return own(EMOJI_GLYPH, bare) ? EMOJI_GLYPH[bare]! : null; // ️ (variation selector) comes and goes between call sites
}

/** Decorative by design (aria-hidden): the label beside it, or the button's aria-label, carries the meaning. */
export function Glyph({ e, size = 20, className = '' }: { e: string; size?: number; className?: string }) {
  const name = glyphFor(e);
  if (!name) return <span aria-hidden="true" className={className || undefined} style={{ fontSize: size * 0.86, lineHeight: 1 }}>{e}</span>;
  const d: Drawing = DRAWINGS[name];
  return (
    <svg className={'glyph' + (className ? ' ' + className : '')} data-glyph={name} aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24">
      {d.fill && <g className="glyph-fill">{d.fill}</g>}
      <g className="glyph-line">{d.line}</g>
    </svg>
  );
}

const TOKEN = new RegExp('((?:' + Object.keys(EMOJI_GLYPH).sort((a, b) => b.length - a.length).join('|') + ')\\uFE0F?)', 'u');
/** Text with its emoji drawn from this set, e.g. a button "📦 นับ substock" or a manual caption — so the manual shows the very icon on the button. */
export function iconText(text: string, size = 16): ReactNode {
  const parts = text.split(TOKEN); // odd entries are the matched emoji
  if (parts.length === 1) return text;
  return parts.map((t, i) => (i % 2 ? <Glyph key={i} e={t} size={size} /> : t));
}
