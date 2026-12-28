// Every form printed from the practice site says so: it looks exactly like the real one, and must never end up in the real file.
const NOTE = 'ตัวอย่างจากโหมดฝึก — ข้อมูลสมมติ ห้ามใช้จริง';
const MARK = `<style>.practice-mark{position:fixed;left:0;right:0;top:42%;z-index:99999;text-align:center;font:700 30pt/1.3 sans-serif;color:rgba(163,43,34,.2);transform:rotate(-24deg);pointer-events:none}
.practice-line{position:fixed;left:0;right:0;bottom:0;z-index:99999;text-align:center;font:700 9pt sans-serif;color:#a32b22;pointer-events:none}</style><div class="practice-mark">${NOTE}</div><div class="practice-line">${NOTE}</div>`;
export const marked = (html: string) => (html.includes('</body>') ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, MARK + '</body>') : html + MARK);
const leaves = (to: unknown) => { try { const u = new URL(String(to ?? ''), window.location.href); return /^https?:$/.test(u.protocol) && u.origin !== window.location.origin; } catch { return false; } };
const stay = () => window.alert('โหมดฝึกไม่เปิดหน้าเว็บนี้ เพราะเป็นของระบบจริง');
/** The app's links into the real project (the password workflow on GitHub) do not open from here. */
export function stayHere(): void {
  document.addEventListener('click', (e) => { const a = (e.target as Element | null)?.closest?.('a[href]'); if (a && leaves(a.getAttribute('href'))) { e.preventDefault(); stay(); } }, true);
}
export function markPrintedForms(): void {
  const open = window.open.bind(window);
  window.open = (...a: Parameters<typeof window.open>) => {
    if (leaves(a[0])) { stay(); return window; }
    const win = open(...a);
    if (win && !a[0]) { const write = win.document.write.bind(win.document); win.document.write = (...h: string[]) => write(marked(h.join(''))); }
    return win;
  };
}
