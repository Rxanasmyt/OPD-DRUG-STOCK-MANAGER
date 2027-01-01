// Regenerates the screenshots used by the in-app manual (public/manual/*.jpg) from the REAL UI with invented demo data.
//   npm run manual:shots        (needs Playwright's Chromium, which is preinstalled in the cloud dev environment)
// Builds the app against fake Firebase modules (vite.manual.config.ts), serves it from disk (no server, no network),
// drives it like a user, and saves phone-sized JPEGs. Re-run it whenever a documented screen changes.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meds, lots, floorLots, users, txs, returnsToday, returnsHistory, dispensedHistory, requestRounds } from './manual-shots/fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// QA runs: SHOT_DARK=1 (OS dark preference → dark theme), SHOT_CHECK=1 (horizontal overflow), SHOT_A11Y=1 (text < 11px), SHOT_OUT=<dir> (not public/manual)
const SHOT_W = Number(process.env.SHOT_W || 390);
const out = process.env.SHOT_OUT ? path.resolve(process.env.SHOT_OUT) : path.join(root, 'public', 'manual');
const dist = path.join(root, '.manual-build');
const only = process.argv[2];
fs.mkdirSync(out, { recursive: true });
if (!only || only !== '--skip-build') execSync('npx vite build -c vite.manual.config.ts', { cwd: root, stdio: 'ignore' });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: SHOT_W, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'th-TH', colorScheme: process.env.SHOT_DARK ? 'dark' : 'light', timezoneId: 'Asia/Bangkok' });
const page = await ctx.newPage();
await page.route('**/*', (r) => {
  const u = new URL(r.request().url());
  if (u.host !== 'localhost') return r.abort();
  let f = path.join(dist, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
  r.fulfill({ body: fs.readFileSync(f), contentType: types[path.extname(f)] || 'application/octet-stream' });
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });

const overflowCheck = (name) => page.evaluate(({ name, W }) => {
  const main = document.querySelector('main'); if (!main) return;
  const bad = [];
  if (main.scrollWidth > main.clientWidth + 1) bad.push('main scrollWidth ' + main.scrollWidth + ' > ' + main.clientWidth);
  for (const e of main.querySelectorAll('*')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (getComputedStyle(e).position === 'fixed') continue;
    let p = e.parentElement, clipped = false; while (p && p !== main) { if (getComputedStyle(p).overflowX !== 'visible') { clipped = true; break; } p = p.parentElement; }
    if (clipped) continue;
    if (r.right > W + 1 || r.left < -1) bad.push(e.tagName + '.' + String(e.className || '').slice(0, 28) + ' "' + (e.textContent || '').trim().slice(0, 22) + '" R' + Math.round(r.right));
    if (bad.length > 4) break;
  }
  return bad.length ? name + ': ' + bad.join(' | ') : null;
}, { name, W: SHOT_W });
// SHOT_A11Y=1: WCAG-2.2-style spot checks on each screen (target size 2.5.8, accessible names 4.1.2 / 1.3.1, tiny text) — report only, never fails the run.
const a11yCheck = (name) => page.evaluate((name) => {
  const out = { small: [], noName: [], tiny: new Set() };
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  for (const e of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [tabindex]:not([tabindex="-1"])')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if ((r.width < 24 || r.height < 24) && e.type !== 'checkbox' && e.type !== 'radio') out.small.push(e.tagName + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 14) + '" ' + Math.round(r.width) + 'x' + Math.round(r.height));
    const label = (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title') || (e.textContent || '').trim() || e.getAttribute('placeholder') || (e.labels && e.labels.length ? 'x' : '') || '');
    if (!label) out.noName.push(e.outerHTML.slice(0, 110));
  }
  for (const e of document.querySelectorAll('main *, nav *')) {
    if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!vis(e)) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 11) out.tiny.add(fs + 'px ' + e.tagName + '.' + (typeof e.className === 'string' ? e.className : '').slice(0, 20) + ' "' + (e.textContent || '').trim().slice(0, 16) + '"');
  }
  const bits = [];
  if (out.small.length) bits.push('small<24px[' + out.small.length + ']: ' + out.small.slice(0, 4).join('; '));
  if (out.noName.length) bits.push('noName[' + out.noName.length + ']: ' + out.noName.slice(0, 4).join('; '));
  if (out.tiny.size) bits.push('text<11px: ' + [...out.tiny].slice(0, 4).join('; '));
  return bits.length ? name + ' → ' + bits.join(' | ') : null;
}, name);
const shot = async (name) => { await page.waitForTimeout(500); if (process.env.SHOT_CHECK) { const o = await overflowCheck(name); if (o) console.log('OVERFLOW ' + o); } if (process.env.SHOT_A11Y) { const o = await a11yCheck(name); if (o) console.log('A11Y ' + o); } await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 82 }); console.log('saved', name); };
const demo = (fn, arg) => page.evaluate(fn, arg);

await page.goto('http://localhost/');
await page.waitForFunction(() => window.__demo && window.__demo.hasAuthListener && window.__demo.hasAuthListener());
await demo(() => window.__demo.fireAuth(null));
await page.waitForSelector('[data-testid=open-manual]');
await shot('01-login');
await page.click('button:has-text("สมัครสมาชิก") >> nth=0'); await shot('01b-register');
await page.click('button:has-text("เข้าสู่ระบบ") >> nth=0');

await demo(() => window.__demo.fireAuth({ uid: 'demo' }));
await page.waitForFunction(() => window.__demo.hasListener('users/demo'));
await demo((u) => window.__demo.fireDoc('users/demo', u), users[0]);
await page.waitForFunction(() => window.__demo.hasListener('meds'));
await demo((d) => {
  const D = window.__demo;
  D.fireCollection('meds', d.meds); D.fireCollection('lots', d.lots); D.fireCollection('floorLots', d.floorLots);
  D.fireCollection('txs', d.txs); D.fireCollection('users', d.users); D.seedCollection('returns', d.returnsToday.concat(d.returnsHistory));
  for (const [path, data] of Object.entries(d.dispensed)) D.seedDoc(path, data);
  for (const [cat, data] of Object.entries(d.rounds)) D.seedDoc('whRequestRounds/' + cat, data);
}, { meds, lots, floorLots, txs, users, returnsToday, returnsHistory: returnsHistory(), dispensed: dispensedHistory(), rounds: requestRounds });
// 💰 what the warehouse charged before (invented prices and makers): read once and kept, so it is there from the start
await page.evaluate(() => {
  const day = (n) => new Date(Date.now() - n * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  const med = (id, k, unit, name, ps) => ({ id, name, unit, points: ps.map(([n, p, c], i) => ({ t: id + i, d: day(n), no: '70' + (120 - n), p, k, q: k * 4, c, lot: 'L' + n, e: day(n - 500) })) });
  window.__demo.seedCollection('medPrices', [
    med('m1', 100, 'เม็ด', 'AMLODIPINE', [[92, 42, 'DEMO-A'], [61, 42, 'DEMO-A'], [33, 45, 'DEMO-B'], [4, 51, 'DEMO-B']]),
    med('m2', 1000, 'เม็ด', 'PARACETAMOL', [[92, 310, 'DEMO-C'], [33, 295, 'DEMO-C'], [4, 268, 'DEMO-A']]),
    med('m3', 500, 'เม็ด', 'METFORMIN', [[61, 180, 'DEMO-B'], [4, 180, 'DEMO-B']]),
    med('m6', 100, 'แคปซูล', 'AMOXICILLIN', [[4, 96, 'DEMO-C']]),
  ]);
});
await page.waitForTimeout(1200);
await shot('02-home');

const nav = async (label) => { await page.click(`nav button:has-text("${label}")`); await page.waitForTimeout(700); };
const more = async (label) => { await nav('เพิ่มเติม'); await page.click(`button:has-text("${label}")`); await page.waitForTimeout(800); };

// --- เติมหน้างาน
await nav('เติมหน้างาน');
await shot('03-transfer');
await page.locator('.chip:has-text("เติมได้เลย")').first().click(); await page.waitForTimeout(700); await shot('03e-transfer-ready');
await page.locator('.chip:has-text("ต่ำกว่า Min")').first().click(); await page.waitForTimeout(600);
// --- นำเข้า HOSxP
await nav('นำเข้า HOSxP');
await shot('04-hosxp-empty');
// --- HOSxP: แนบไฟล์ตัวอย่าง (สร้างจากยาตัวอย่างในแอป — ชื่อเรียงต่างกันเพื่อโชว์การจับคู่อัจฉริยะ)
const XLSX = createRequire(import.meta.url)('xlsx');
const d = new Date(Date.now() - 86400000 + 7 * 3600000); // yesterday in Bangkok, read with the UTC getters: the machine's own day is behind after midnight there
const thMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const dateTxt = `${d.getUTCDate()} ${thMonths[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
const HDR = ['No.', 'รายการยา', 'ความแรง', 'หน่วย', 'รายการ', 'จำนวน', 'มูลค่า', 'ต้นทุน'];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
  [`รายงานการใช้ยา ${dateTxt} - ${dateTxt}`], HDR,
  [1, 'Amlodipine', '10 mg', 'เม็ด', 410, 1558, 3895, 2800],
  [2, 'Paracetamol', '500 mg', 'เม็ด', 980, 2400, 6000, 3100],
  [3, 'Metformin tablet', '500 mg', 'เม็ด', 300, 620, 1550, 900],
  [4, 'Omeprazole capsule', '20 mg', 'แคปซูล', 120, 180, 450, 260],
  [5, 'Ceftriaxone inj', '1 g', 'ขวด', 30, 35, 1750, 900],
  [6, 'Loratadine', '10 mg', 'เม็ด', 150, 210, 525, 300],
  [7, 'ยาตัวอย่างที่ไม่มีในแอป XYZ', '5 mg', 'เม็ด', 4, 12, 60, 40],
  ['', 'รวม', '', '', 1994, 5015, 14230, 8300],
]), 'Sheet1');
const xlsxPath = path.join(root, '.manual-build', 'demo-hosxp.xlsx');
fs.writeFileSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
await nav('นำเข้า HOSxP');
await page.setInputFiles('input[type=file]', xlsxPath);
await page.waitForSelector('[data-testid=reconcile-status]');
const scrollMain = (y) => page.evaluate((v) => { document.querySelector('main').scrollTop = v; }, y);
await page.waitForTimeout(4200); // let the toast fade out
await scrollMain(0); await shot('05-hosxp-attached');
await page.evaluate(() => document.getElementById('reconcile-fix-area').scrollIntoView({ block: 'start' })); await shot('05b-hosxp-fix');
const accept = page.locator('[data-testid=accept-safe-all]');
if (await accept.count()) { await accept.first().click(); await page.waitForTimeout(600); }
await scrollMain(0);
await page.waitForTimeout(4200);
// resolve the leftover unknown row (skip it), acknowledge the unusual quantity → ready
const skipBtn = page.locator('[data-testid=file-row-fixer] button:has-text("ไม่ต้อง")');
if (await skipBtn.count()) { await skipBtn.first().click(); await page.waitForTimeout(500); }
const ack = page.locator('[data-testid=ack-unusual] input[type=checkbox]');
if (await ack.count()) { await ack.first().check(); await page.waitForTimeout(400); }
await scrollMain(0); await page.waitForTimeout(300);
await shot('06-hosxp-ready');
await page.click('.rc-commit-btn');
await page.waitForTimeout(700);
await shot('06b-hosxp-confirm');
await page.locator('button:has-text("ยืนยัน")').last().click();
await page.waitForSelector('[data-testid=reconcile-result]', { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(4200);
await page.evaluate(() => document.querySelector('[data-testid=reconcile-result]')?.scrollIntoView({ block: 'start' }));
await shot('07-hosxp-result');

const probe = async (label) => console.log('PROBE', label, JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('main button, main input, main [role=tab]')).slice(0, 40).map((e) => (e.tagName === 'INPUT' ? 'INPUT:' + (e.placeholder || e.type) : (e.textContent || '').trim().slice(0, 28))))));
if (process.env.PROBE) {
  await nav('เติมหน้างาน'); await probe('transfer');
  await nav('รับเข้า'); await probe('receive');
  await nav('เพิ่มเติม'); await page.click('[data-testid="more-returns"]'); await page.waitForTimeout(800); await probe('returns');
  await more('ยาเสีย / ยาหมดอายุ'); await probe('adjust');
  await more('นับสต็อกหน้างาน และ substock'); await probe('count');
}
// --- เติมหน้างาน: เลือกยา → ตรวจสอบ → เสร็จสิ้น
await nav('เติมหน้างาน');
await scrollMain(0);
const plus = page.locator('main button:text-is("+")');
await plus.first().click();
await page.locator('main input[inputmode="numeric"]').first().fill('300');
await page.waitForTimeout(400);
await page.waitForTimeout(3600);
await scrollMain(140); await shot('03b-transfer-added');
await page.locator('button:has-text("ตรวจสอบ")').last().click();
await page.waitForTimeout(1000); await shot('03c-transfer-confirm');
await page.locator('button:has-text("ยืนยันการเติมหน้างาน")').click();
await page.waitForTimeout(500);
if (await page.locator('text=ตรวจก่อนบันทึก').count()) { await shot('03c2-transfer-warn'); await page.locator('button:has-text("ยืนยัน")').last().click(); }
await page.waitForTimeout(1200); await shot('03d-transfer-done');
// one drug saved on its own card, then the sheet after a scan (the code typed by hand: there is no camera here)
await nav('หน้าหลัก'); await nav('เติมหน้างาน'); await page.locator('.chip:has-text("ต่ำกว่า Min")').first().click(); await page.waitForTimeout(700); await scrollMain(0); // shelves the file emptied wait to be counted, so they are not under "เติมได้เลย"
await plus.first().click(); await page.click('[data-testid=card-save]'); await page.waitForSelector('[data-testid=save-review]'); await page.waitForTimeout(500); await shot('03h-save-review'); await page.click('[data-testid=review-yes]'); await page.waitForSelector('[data-testid=filled-bar] button'); await page.waitForTimeout(3000); await shot('03f-transfer-saved');
// the sheet on the screen: one line in full, one that filled its shelf; nothing is saved
await scrollMain(0); await page.click('[data-testid=open-sheet]'); await page.waitForSelector('.rs-t'); await page.locator('.rs-tick:not([data-on])').nth(0).click();
for (const b of await page.locator('button.rs-ink').all()) { await b.click(); await page.waitForTimeout(200); await page.click('.rs-pm[data-plus]'); await page.waitForTimeout(200); if (await page.locator('.rs-full').count()) { await page.click('.rs-full'); break; } }
await page.waitForTimeout(700); await scrollMain(0); await page.waitForTimeout(300); await shot('03i-refill-sheet');
await page.click('.rs-two [data-loc=floor]'); await page.locator('.rs-cf input').last().fill('120'); await page.locator('.rs-cq button').last().click(); await page.waitForTimeout(600); await page.evaluate(() => document.querySelector('.rs-count').scrollIntoView({ block: 'center' })); await page.waitForTimeout(400); await shot('03j-sheet-count');
// the substock counted on the sheet: one that agreed, another one open
await page.click('.rs-mode [data-m=sub]'); await scrollMain(0); const clear = page.locator('[data-count]:not(:has(.rs-new))'); await clear.first().locator('.rs-tick').click(); await page.waitForTimeout(900); await clear.last().locator('button.rs-ink').click(); await page.waitForTimeout(400); await page.locator('.rs-cf input').first().fill('12'); await scrollMain(0); await page.waitForTimeout(500); await shot('03k-sheet-count-sub'); await nav('เติมหน้างาน');
await page.click('[aria-label="สแกน QR เติมหน้างาน"]'); await page.locator('button:has-text("กรอกรหัสด้วยมือ")').first().click(); await page.waitForTimeout(400);
await page.fill('input[placeholder="เช่น MED-0035"]', await page.evaluate(() => window.__demo.dump('meds').find((m) => /metformin/i.test(m.name)).code)); await page.click('button:has-text("ยืนยันรหัส")');
await page.waitForSelector('[data-testid=scan-save-next]'); await page.waitForTimeout(3600); await shot('03g-transfer-scan');
await page.locator('button:has-text("ยกเลิกรายการนี้")').click(); await page.waitForTimeout(500);
// --- รับเข้า
await nav('รับเข้า'); await scrollMain(0); await shot('08-receive');
// --- ใบขอเบิก: the four categories, the check walk, and the last look before a sheet is issued
const reloadRounds = async (days) => { // re-seeds the rounds as issued `days` earlier; the clock is moved past the 10-minute cache while the screen reads them again
  await nav('หน้าหลัก');
  await page.evaluate(({ rounds, days }) => { for (const [c, r] of Object.entries(rounds)) window.__demo.seedDoc('whRequestRounds/' + c, { ...r, printedAt: r.printedAt - days * 864e5 }); const real = Date.now; window.__clock = (window.__clock ?? 0) + 11 * 6e4; const by = window.__clock; Date.now = () => real() + by; setTimeout(() => { Date.now = real; }, 600); }, { rounds: requestRounds, days });
  await nav('รับเข้า'); await page.click('[data-testid=recv-tab-order]'); await page.waitForTimeout(700);
};
await reloadRounds(16);
await page.evaluate(() => { const d = document.querySelector('[data-testid=print-block]'); if (d) d.open = true; document.querySelector('[data-testid=requisition-desk]').scrollIntoView({ block: 'start' }); }); await page.waitForTimeout(500); await shot('08j-req-desk');
await page.click('[data-testid=req-count-tab]'); await page.waitForSelector('[data-testid=req-count] [data-count]'); await page.locator('[data-count]:not([data-state=done]) .rs-tick').first().click(); await page.waitForTimeout(900); await page.locator('[data-count]:not([data-state=done]) button.rs-ink').first().click(); await page.waitForTimeout(500); await page.locator('.rs-cf input').first().fill('12'); await scrollMain(0); await page.waitForTimeout(300); await shot('08k-req-count');
await page.click('[data-testid=to-desk]'); await page.waitForTimeout(600); await page.evaluate(() => { const d = document.querySelector('[data-testid=print-block]'); if (d) d.open = true; });
await page.click('[data-testid=req-issue-tab]'); await page.waitForSelector('[data-testid=issue-sheet]'); await page.waitForTimeout(700); await page.locator('.rd-owed input').first().check(); await page.waitForTimeout(400); await shot('08l-req-issue');
await page.click('[data-testid=issue-look]'); await page.waitForSelector('[data-testid=req-paper]'); await page.waitForTimeout(700); await shot('08n-req-paper'); await page.click('.rqp-foot .btn-outline'); await page.waitForTimeout(400);
await page.keyboard.press('Escape'); await page.waitForTimeout(600); await reloadRounds(0);
// printed, on the way to the warehouse: one button for every sheet, then the sheet that puts a round or a day right
await page.evaluate(() => { const d = document.querySelector('[data-testid=print-block]'); if (d) d.open = true; document.querySelector('[data-testid=req-unsent]').scrollIntoView({ block: 'start' }); }); await page.waitForTimeout(500); await shot('08r-req-sent');
await page.click('[data-testid=req-tab] .rd-fix'); await page.waitForSelector('[data-testid=req-edit]'); await page.waitForTimeout(700); await shot('08s-req-edit');
await page.keyboard.press('Escape'); await page.waitForTimeout(600); await page.click('[data-testid=recv-tab-in]'); await scrollMain(0);
// --- แนบไฟล์ใบเบิกจากคลัง: an invented slip, one line whose code points at another strength
await page.evaluate(() => { const code = { m1: '9100001', m2: '9100002', m4: '9100004', m5: '9100005', m6: '9100006' }; window.__demo.fireCollection('meds', window.__demo.dump('meds').map((m) => (code[m.id] ? { ...m, whCode: code[m.id], packSize: { m2: 500, m6: 500 }[m.id] ?? 100 } : m))); });
await page.setInputFiles('[data-testid=slip-file]', { name: 'slip.csv', mimeType: 'text/csv', buffer: Buffer.from(['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099001', 'วันที่ใบเบิก,5 มกราคม 2570', '9100001,Amlodipine 10mg tab 10mg,20 X 100,32.00,640.00,15/7/2572,ABC001,A72071,160', '9100002,Paracetamol 500mg tab 500mg,4 X 500,95.00,380.00,24/3/2573,ABC002,P73032,12', '9100004,Simvastatin 40mg tab 40mg,6 X 100,71.00,426.00,15/8/2573,ABC003,S73081,20', '9100005,Omeprazole 20mg tab 20mg,10 X 100,50.00,500.00,1/6/2571,ABC001,O71061,0', ',,5 X 100,50.00,250.00,26/10/2571,ABC001,O71102,74', '9100006,Amoxycillin 500mg tab 500mg,2 X 500,535.00,"1,070.00",29/5/2572,ABC004,X72051,3', 'รายการรวม,6,รายการ,มูลค่ารวม,"3,266.00"'].join('\n')) });
// two of its drugs were already received in this round: the question first, then the slip with that answered
await page.waitForSelector('[data-testid=slip-twice]'); await page.waitForTimeout(1200); await shot('08q-receive-twice');
await page.click('[data-testid=slip-twice-all]'); await page.waitForTimeout(700); await shot('08h-receive-slip');
await page.click('[data-testid=slip-ready]'); await page.waitForTimeout(400); await page.locator('.ws-qty').first().click(); await page.waitForTimeout(500); await page.evaluate(() => document.querySelector('[data-testid=slip-ready]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await shot('08w-slip-qty'); await page.getByRole('button', { name: 'เสร็จ' }).click();
// --- แนบใบหลังจากนับไปแล้ว: a slip of four days ago, two of its drugs counted since then
await page.locator('[data-testid=wh-slip] button:has-text("เอาไฟล์ออก")').click();
const slipDay = await page.evaluate(() => { const D = window.__demo, had = D.dump('txs'), d = new Date(Date.now() - 4 * 864e5 + 7 * 36e5); window.__hadTxs = had;
  D.fireCollection('txs', [...[['m5', 990], ['m6', 1040]].map(([id, qty], i) => { const m = D.dump('meds').find((x) => x.id === id); return { id: 'cnt' + i, type: 'count', loc: 'substock', reason: 'นับสต็อก', name: m.name, medId: id, qty, unit: m.unit, by: 'ภก.ตัวอย่าง', ts: Date.now() - 2 * 864e5 }; }), ...had]);
  return d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + (d.getUTCFullYear() + 543); });
await page.setInputFiles('[data-testid=slip-file]', { name: 'slip.csv', mimeType: 'text/csv', buffer: Buffer.from(['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099003', 'วันที่ใบเบิก,' + slipDay, '9100005,Omeprazole 20mg tab 20mg,10 X 100,50.00,500.00,1/6/2571,ABC001,O71061,0', '9100006,Amoxycillin 500mg tab 500mg,2 X 500,535.00,"1,070.00",29/5/2572,ABC004,X72051,3', 'รายการรวม,2,รายการ,มูลค่ารวม,"1,570.00"'].join('\n')) });
await page.waitForSelector('[data-testid=wh-slip]'); await page.waitForTimeout(1200);
for (let i = 0; i < 3 && await page.locator('[data-testid=slip-twice]').count(); i++) { await page.locator('[data-testid=slip-twice] button[data-k=alt]').first().click(); await page.waitForTimeout(400); } // the question about counting comes last
await page.waitForSelector('[data-testid=slip-counted]'); await page.waitForTimeout(700); await shot('08u-receive-counted');
await page.evaluate(() => window.__demo.fireCollection('txs', window.__hadTxs));
// --- ใบจริงของยาที่รับล่วงหน้าไว้: the same slip again, with one drug already received ahead of it
await page.locator('[data-testid=wh-slip] button:has-text("เอาไฟล์ออก")').click();
await page.evaluate(() => { const D = window.__demo, m = D.dump('meds').find((x) => /amlodipine/i.test(x.name) && /10/.test(x.name)); D.seedCollection('advances', [{ id: 'adv1', medId: m.id, name: m.name, unit: m.unit, qty: 500, settled: 0, open: true, slip: 'OOC-20990101-001', lotNo: 'รอใบ OOC-20990101-001', txId: 't', ts: Date.now() - 3 * 864e5, by: 'ภก.ตัวอย่าง' }]); });
await page.setInputFiles('[data-testid=slip-file]', { name: 'slip.csv', mimeType: 'text/csv', buffer: Buffer.from(['ใบเบิกเวชภัณฑ์/พัสดุ จากคลัง,,เลขที่ใบเบิก,7099002', 'วันที่ใบเบิก,8 มกราคม 2570', '9100001,Amlodipine 10mg tab 10mg,20 X 100,32.00,640.00,15/7/2572,ABC001,A72071,160', '9100005,Omeprazole 20mg tab 20mg,10 X 100,50.00,500.00,1/6/2571,ABC001,O71061,0', 'รายการรวม,2,รายการ,มูลค่ารวม,"1,140.00"'].join('\n')) });
await page.waitForSelector('[data-testid=slip-overlap]'); await page.waitForTimeout(1200);
await page.locator('[data-testid=slip-twice] button[data-k=alt]').first().click(); await page.waitForTimeout(700); await shot('08i-receive-advance');
await page.locator('[data-testid=wh-slip] button:has-text("เอาไฟล์ออก")').click(); await page.waitForTimeout(300); await scrollMain(0);
// --- รอตรวจรับ: what is in stock without a real slip
await page.evaluate(() => { const D = window.__demo, by = 'ภก.ตัวอย่าง', d = (n) => Date.now() - n * 864e5; const pick = (id) => D.dump('meds').find((m) => m.id === id);
  D.seedCollection('advances', [['m1', 500, 16, 'OOC-20990101-001'], ['m4', 300, 4, 'OOC-20990113-002'], ['m5', 200, 4, 'OOC-20990113-002']].map(([id, qty, days, slip], i) => ({ id: 'adv' + i, medId: id, name: pick(id).name, unit: pick(id).unit, qty, settled: 0, open: true, slip, lotNo: 'รอใบ ' + slip, txId: 't' + i, ts: d(days), by }))); });
await nav('หน้าหลัก'); await nav('รับเข้า'); await page.click('[data-testid=recv-tab-wait]'); await page.waitForTimeout(800); await scrollMain(0);
await page.waitForSelector('[data-testid=una-all]'); await shot('08m-receive-wait');
// ยืมจาก รพ.อื่น (invented hospitals)
await page.evaluate(() => { const D = window.__demo, by = 'ภก.ตัวอย่าง', pick = (id) => D.dump('meds').find((m) => m.id === id);
  D.seedCollection('advances', [['m1', 500, 0, 9, 'รพ.ตัวอย่างหนึ่ง'], ['m4', 300, 100, 9, 'รพ.ตัวอย่างหนึ่ง'], ['m5', 200, 0, 3, 'รพ.ตัวอย่างสอง']].map(([id, qty, settled, days, lender], i) => ({ id: 'loan' + i, medId: id, name: pick(id).name, unit: pick(id).unit, qty, settled, open: true, slip: '', lender, lotNo: 'ยืม ' + lender, txId: 'l' + i, ts: Date.now() - days * 864e5, by, ...(i < 2 ? { due: new Date(Date.now() + 7 * 36e5 + 2 * 864e5).toISOString().slice(0, 10) } : {}) }))); });
await nav('หน้าหลัก'); await nav('รับเข้า'); await page.click('[data-testid=recv-tab-wait]'); await page.waitForTimeout(800); await page.click('[data-testid=una-kind-loan]'); await page.getByRole('tab', { name: 'ตามโรงพยาบาล' }).click(); await page.waitForTimeout(500); await scrollMain(0); await shot('08v-receive-loan');
await page.evaluate(() => window.__demo.seedCollection('advances', []));
await nav('หน้าหลัก'); await nav('รับเข้า'); await page.click('[data-testid=recv-tab-wait]'); await page.waitForTimeout(500); await page.click('[data-testid=recv-tab-order]'); await page.waitForTimeout(500); // the screen reads the emptied list again
// --- ค้างส่งจากคลัง: what was asked for and has not come
// the receipts behind what the invented requisitions say has come
await page.evaluate(() => { const D = window.__demo, had = D.dump('txs'), by = 'ภก.ตัวอย่าง ใจดี', at = Date.now() - 4.8 * 864e5; window.__noDeliveries = had;
  const rows = [['m1', 900, 0, '7099001', 'A2611'], ['m2', 1000, 0, '7099001', 'P2612'], ['m2', 1000, 2, '7099002', 'P2701'], ['m5', 1000, 0, '7099001', 'O2612'], ['m9', 30, 1, '7099003', 'H2611']].map(([id, qty, later, no, lot], i) => { const m = D.dump('meds').find((x) => x.id === id);
    return { id: 'del' + i, type: 'receive_from_central', name: m.name, medId: id, qty, unit: m.unit, from: 'คลังยาใหญ่', to: 'substock', by, ts: at + later * 864e5, note: 'ใบเบิก ' + no + ' · lot ' + lot + ' exp 1 ม.ค. 71' }; });
  D.seedCollection('txs', [...rows, ...had]); D.fireCollection('txs', [...rows, ...had]); });
await page.click('[data-testid=requisition-tracker] .rq-head'); await page.waitForTimeout(700);
await page.evaluate(() => document.querySelector('[data-testid=requisition-tracker]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(700); await shot('08g-receive-tracker');
await page.click('.rq-seg [data-k=part]'); await page.waitForTimeout(300); await page.locator('.rq-open').first().click(); await page.waitForTimeout(700); await page.evaluate(() => document.querySelector('.rq-seg')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await shot('08y-receive-lines');
await page.click('[data-testid=rq-typing]'); await page.waitForTimeout(400); await page.locator('.rq-in input').first().fill('2'); await page.waitForTimeout(300); await page.evaluate(() => document.querySelector('.rq-hint')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await shot('08x-receive-paper'); await page.locator('.rq-in input').first().fill(''); await page.click('[data-testid=rq-typing]'); await page.waitForTimeout(300);
await page.evaluate(() => { const D = window.__demo; D.seedCollection('txs', window.__noDeliveries); D.fireCollection('txs', window.__noDeliveries); });
await page.click('[data-testid=requisition-tracker] .rq-head'); await page.waitForTimeout(400); await page.click('[data-testid=recv-tab-in]');
await page.fill('input[placeholder*="ค้นหา / สแกนชื่อยา"]', 'AMLODIPINE'); await page.waitForTimeout(700);
await page.evaluate(() => document.querySelector('input[placeholder*="สแกนชื่อยา"]').scrollIntoView({ block: 'start' }));
await shot('08b-receive-search');
await page.getByText('AMLODIPINE 10 mg เม็ด').first().click();
await page.waitForTimeout(900); await shot('08c-receive-form');
await page.fill('input[placeholder="เช่น A2609"]', 'A2609');
await page.getByLabel('เดือนหมดอายุ', { exact: true }).selectOption('12'); await page.getByLabel('ปีหมดอายุ', { exact: true }).selectOption('2027');
const qtyInputs = page.locator('[role=dialog] input, .bottom-sheet input, input[inputmode]');
// the quantity box by its own label — "the last <input> on the page" stopped being it once other screens kept inputs mounted
await page.locator('.rs-qty input').first().fill('6'); // boxes
await page.waitForTimeout(400); await shot('08d-receive-filled');
await page.locator('button:has-text("เพิ่มลงใบรับ")').click();
await page.waitForTimeout(900); await page.click('[data-testid=recv-kind-ok]'); await page.locator('button:has-text("รับเข้า substock")').last().scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot('08e-receive-list');
await page.locator('button:has-text("รับเข้า substock")').last().click(); await page.click('[data-testid=review-yes]'); 
await page.waitForTimeout(1200); await shot('08f-receive-done');
await probe('receive-done');
// --- รับเข้าล่าสุดของฉัน: a slip received by mistake, taken back as a whole
await page.evaluate(() => { const D = window.__demo, had = D.dump('txs'), by = had.find((t) => t.type === 'receive_from_central' && Date.now() - t.ts < 36e5)?.by; window.__hadTxs = had;
  const rows = ['m1', 'm2', 'm4', 'm5', 'm6'].map((id, i) => { const m = D.dump('meds').find((x) => x.id === id); return { id: 'slip' + i, type: 'receive_from_central', name: m.name, medId: m.id, qty: [500, 300, 200, 60, 100][i], unit: m.unit, from: 'คลังยาใหญ่', to: 'substock', by, ts: Date.now() - 6e5, note: 'ใบเบิก 7099001 · lot A' + i + ' exp 31 ธ.ค. 72' }; });
  D.fireCollection('txs', [...rows, ...had]); });
await page.locator('button:has-text("ทำรายการต่อ")').click(); await page.waitForTimeout(700); await page.click('[data-testid=recent-moves-receive] .rt-today-head'); await page.waitForTimeout(400); await page.click('.rt-slip-main'); await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('[data-testid=recent-moves-receive]').scrollIntoView({ block: 'center' })); await shot('08t-receive-undo');
// "แก้ไข" on one line of it: the sheet looks for the lot the goods went into
await page.evaluate(() => { const D = window.__demo; window.__hadLots = D.dump('lots'); D.fireCollection('lots', [...window.__hadLots, { id: 'slipLot', medId: 'm1', lotNo: 'A0', exp: Date.UTC(2029, 11, 31), qty: 500 }]); });
await page.getByRole('button', { name: /^แก้ไขรับเข้า/ }).first().click(); await page.getByTestId('receipt-edit').waitFor(); await page.getByTestId('receipt-edit').locator('.bq input').first().fill('3'); await page.waitForTimeout(700); await shot('08u-receive-edit');
await page.keyboard.press('Escape'); await page.getByTestId('receipt-edit').waitFor({ state: 'detached' }); await page.evaluate(() => window.__demo.fireCollection('lots', window.__hadLots));
await page.evaluate(() => window.__demo.fireCollection('txs', window.__hadTxs));
// --- ปรับยอด/คืนยา
await nav('เพิ่มเติม'); await page.click('[data-testid="more-returns"]'); await page.waitForTimeout(800);
await page.fill('input[placeholder="เช่น 1234567"]', '6611111');
await page.waitForTimeout(400); await shot('11b-adjust-return');
await page.fill('input[placeholder="ค้นหาชื่อยา"]', 'PARACETAMOL'); await page.waitForTimeout(500);
await page.getByText('PARACETAMOL 500 mg เม็ด').first().click(); await page.waitForTimeout(600);
await page.evaluate(() => { const e = Array.from(document.querySelectorAll('input')).filter((i) => i.type !== 'hidden'); });
await page.locator('label:has-text("จำนวนที่คืน") input').first().fill('20');
await page.waitForTimeout(300); await scrollMain(380); await shot('11c-return-reasons');
await page.getByRole('button', { name: 'ไม่ประสงค์รับยา', exact: true }).click(); await page.waitForTimeout(500);
await scrollMain(760); await shot('11d-return-bar');
// --- ตะกร้าคืนยา: เพิ่มรายการ แล้วกด "แก้ไข" เพื่อแก้ก่อนบันทึก (ถ่ายแล้วยกเลิก/ลบเพื่อไม่กระทบภาพถัดไป)
await page.getByRole('button', { name: 'ทีละหลายตัว' }).click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: '+ เพิ่มลงตะกร้า' }).click(); await page.waitForTimeout(500);
await page.getByRole('button', { name: /^แก้ไข / }).first().click(); await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('[data-testid=return-edit-banner]')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await shot('11f-return-cart-edit');
await page.getByRole('button', { name: 'ยกเลิกแก้ไข' }).click(); await page.waitForTimeout(300);
await page.locator('[data-editing], div:has(> button:has-text("ลบ"))').getByRole('button', { name: 'ลบ' }).first().click().catch(() => {}); await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('[data-testid=today-returns]')?.scrollIntoView({ block: 'start' }));
await page.locator('[data-testid=today-returns] button:has-text("รายการคืนวันนี้")').click(); await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('[data-testid=today-returns]')?.scrollIntoView({ block: 'start' }));
await shot('11e-return-today');
// --- คืนยา ทีละตัว: save one → the "บันทึกคืนยาแล้ว" card with "+ คืนเพิ่ม HN เดิม"
await page.getByRole('button', { name: 'ทีละตัว', exact: true }).click(); await page.waitForTimeout(300);
if (!(await page.inputValue('input[placeholder="เช่น 1234567"]').catch(() => ''))) await page.fill('input[placeholder="เช่น 1234567"]', '6611111');
await page.fill('input[placeholder="ค้นหาชื่อยา"]', 'PARACETAMOL'); await page.waitForTimeout(500);
await page.getByText('PARACETAMOL 500 mg เม็ด').first().click(); await page.waitForTimeout(500);
await page.locator('label:has-text("จำนวนที่คืน") input').first().fill('20');
await page.getByRole('button', { name: 'ไม่ประสงค์รับยา', exact: true }).click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'บันทึกรับคืน', exact: true }).click(); await page.click('[data-testid=review-yes]'); 
await page.locator('[data-testid=return-saved]').waitFor({ timeout: 8000 }); await page.waitForTimeout(700);
await scrollMain(0); await shot('11g-return-saved');
// --- เพิ่มเติม และหน้าย่อย
await nav('เพิ่มเติม'); await shot('10-more');
for (const [id, label] of [['11-adjust', 'ยาเสีย / ยาหมดอายุ'], ['12-count', 'นับสต็อกหน้างาน และ substock'], ['14-par', 'par อัตโนมัติ'], ['15-report', 'รายงานและ Export'], ['16-substockcard', 'บัตรคุมยา'], ['17-labels', 'ระบบฉลาก QR'], ['18-admin', 'จัดการผู้ใช้'], ['19-meds', 'จัดการรายการยา']]) {
  await more(label); await shot(id);
}
// --- ปรับ Min/Max อัตโนมัติทุกสัปดาห์: รายการที่ปรับรอบล่าสุด
{
  const at = Date.now() - 864e5, rows = [[0, 320, 400, 160, 200, 1500, 1500], [2, 700, 800, 380, 450, 2600, 3000], [3, 1100, 800, 600, 500, 2400, 2400], [4, 420, 500, 230, 290, 1700, 2000]];
  await page.evaluate(({ recs, last }) => { window.__demo.seedCollection('parAdjustments', recs); window.__demo.fireDoc('meta/settings', { autoParLast: last, parModel: { days: 58, drugs: 210, k: [1.1, 1, 1, 1], check: { shelf: { n: 740, ok: 718 }, sub: { n: 900, ok: 819 } } } }); }, {
    recs: rows.map(([i, beforeFloor, afterFloor, beforeMin, afterMin, beforeSub, afterSub]) => ({ id: 'ap' + i, medId: meds[i].id, medName: meds[i].name, category: 'c', beforeFloor, afterFloor, beforeMin, afterMin, beforeSub, afterSub, used30AtAdjust: 1, usedPrev30AtAdjust: 1, adjustedAt: at, adjustedBy: 'ระบบอัตโนมัติ' })),
    last: { at, changed: 4, up: 3, down: 1, limited: 0 },
  });
  await more('par อัตโนมัติ'); await page.getByRole('button', { name: 'ดูรายการที่ปรับ' }).click(); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('[data-testid=auto-par]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await shot('14b-auto-par');
}
// --- ทำไมได้เลขนี้: ที่มาของค่าแนะนำของยาหนึ่งตัว (ตัวเลขสมมติ แล้วคืนค่าเดิม)
{
  const keep = await page.evaluate(() => { const all = window.__demo.dump('meds'); window.__demo.fireCollection('meds', all.map((m) => (m.name.startsWith('METFORMIN') ? { ...m, used30: 5200, usedPrev30: 4900, recentStockoutDays30: undefined, parForecast: { cls: 'B', min: 610, max: [330, 610, 860, 1090, 1310, 1520, 1720, 1910, 2100, 2280], rate: 248, sd: 74, z: 1.5, cycle: { w: 17, need: 4680, own: 0.23 }, days: 58, wd: { p: [0.86, 1.72, 0.78, 0.94, 0.7], q: [205, 440, 180, 228, 160], cover: 4 } } } : m))); return all; });
  await more('จัดการรายการยา'); await page.locator('main input').first().fill('METFORMIN'); await page.waitForTimeout(700);
  await page.getByText('METFORMIN 500 mg เม็ด').first().click(); await page.waitForTimeout(700);
  if (!(await page.locator('[data-testid=par-explain]').count())) { await page.getByRole('button', { name: /แก้ไข/ }).first().click(); await page.waitForTimeout(700); }
  await page.locator('[data-testid=par-explain] summary').click(); await page.waitForTimeout(400);
  await page.evaluate(() => { const e = document.querySelector('[data-testid=par-explain]'); if (e) { e.style.scrollMarginTop = '80px'; e.scrollIntoView({ block: 'start' }); } }); await page.waitForTimeout(400); await shot('14c-par-why');
  await page.evaluate(() => { const e = document.querySelector('[data-testid=par-by-weekday]'); if (e) { e.style.scrollMarginTop = '80px'; e.scrollIntoView({ block: 'start' }); } }); await page.waitForTimeout(400); await shot('14d-par-by-day');
  await page.evaluate((all) => window.__demo.fireCollection('meds', all), keep); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  const cancel = page.locator('[role=dialog] .mf-foot button:has-text("ยกเลิก")'); if (await cancel.count()) { await cancel.first().click(); await page.waitForTimeout(500); }
}
// --- ใส่วันหมดอายุ (ยาเสีย / ยาหมดอายุ → ยาหมดอายุ)
await more('ยาเสีย / ยาหมดอายุ'); await page.locator('.adj-type[data-type=expired]').click(); await page.waitForTimeout(500);
if (await page.locator('.xf-in select').count() === 0) await page.locator('.xf-tools .chip:has-text("ไม่รู้วันทั้งหมด")').click();
await page.locator('.xf-in select').nth(0).selectOption('8'); await page.locator('.xf-in select').nth(1).selectOption(String(new Date().getFullYear() + 1)); await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('[data-testid=expiry-fill]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(500); await shot('11h-expiry-fill');
await more('จัดการรายการยา');
// --- ฟอร์มเพิ่มยา: ชื่อคล้ายกัน + ส่วนที่ยังไม่ได้กรอก (we are on จัดการรายการยา, the last screen of the loop above)
await page.locator('main button:has-text("เพิ่มยาใหม่")').first().click(); await page.waitForTimeout(600);
await page.locator('[role=dialog] input').first().fill('Amlodipine 10'); await page.waitForTimeout(600); await shot('19b-med-form');
await page.locator('[role=dialog] .mf-foot button:has-text("ยกเลิก")').click(); await page.waitForTimeout(500);
// --- บัตรคุมยาแบบบัตรกระดาษ: ยาตัวอย่างที่มีประวัติรับ-จ่าย (ใส่ประวัติสมมติชั่วคราว แล้วคืนค่าเดิม)
{
  const DAYm = 86400000, nowm = Date.now(); const cardRows = []; let ck = 0;
  const mkc = (type, qty, daysAgo, note, extra = {}) => cardRows.push({ id: 'pc' + (ck++), type, name: 'AMLODIPINE 10 mg เม็ด', medId: 'm1', qty, unit: 'เม็ด', by: 'ภก.ตัวอย่าง ใจดี', ts: nowm - daysAgo * DAYm, note, from: type === 'receive_from_central' ? 'คลังยาใหญ่' : 'substock', to: type === 'receive_from_central' ? 'substock' : 'floor', ...extra });
  // receipts 1,500 + 2,000 − issues 2,150 − recount 50 = 1,300 = the demo drug's live substock, so every running balance on the card is a sane positive number
  mkc('receive_from_central', 1500, 60, 'ใบเบิก REQ-6910-01 · lot O2608 exp 22 ส.ค. 70');
  for (const [dd, qq] of [[55, 300], [50, 400], [44, 300]]) mkc('transfer_to_floor', qq, dd, 'FEFO lot O2608 (' + qq + ')');
  mkc('receive_from_central', 2000, 40, 'ใบเบิก REQ-6911-02 · lot O2701 exp 10 ก.ย. 70');
  for (const [dd, qq] of [[38, 500], [31, 300], [24, 350]]) mkc('transfer_to_floor', qq, dd, 'FEFO lot ' + (dd > 35 ? 'O2608' : 'O2701') + ' (' + qq + ')');
  mkc('count', -50, 18, 'นับได้ 1,350 (น้อยกว่าในระบบ 50)', { loc: 'substock' }); // a recount: shown as ปรับ −50, not as an issue
  await demo((rows) => { window.__demo.seedCollection('txs', rows); window.__demo.fireCollection('txs', rows); }, cardRows);
  await more('บัตรคุมยา');
  await page.fill('input[placeholder="ค้นหาชื่อยา"]', 'Amlodipine'); await page.waitForTimeout(400);
  await page.locator('main').getByText('AMLODIPINE', { exact: false }).first().click(); await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelector('[data-testid=paper-ledger]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(900);
  await shot('16b-substockcard-paper');
  await demo((rows) => window.__demo.fireCollection('txs', rows), txs);
}
// --- ⚖️ เบิกเข้าชั้น เทียบ จ่ายจริง
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.evaluate(() => { // invented figures, one drug per kind of result
  const day = (n) => new Date(Date.now() - n * 86400000 + 7 * 3600000).toISOString().slice(0, 10), rows = [];
  const cut = (medId, name, qty, reportedQty, n) => rows.push({ id: 'rc' + rows.length, type: 'reconcile_hosxp', medId, name, qty: -qty, reportedQty, coveredFrom: day(n), coveredTo: day(n), unit: 'เม็ด', by: 'x', ts: Date.now() - n * 86400000 });
  const fill = (medId, name, qty, n) => rows.push({ id: 'rc' + rows.length, type: 'transfer_to_floor', medId, name, qty, unit: 'เม็ด', by: 'x', ts: Date.now() - n * 86400000 });
  cut('m3', 'METFORMIN', 150, 1300, 2); fill('m3', 'METFORMIN', 200, 3); cut('m1', 'AMLODIPINE', 260, 900, 2); cut('m2', 'PARACETAMOL', 700, 700, 2); fill('m2', 'PARACETAMOL', 1000, 3);
  cut('m6', 'AMOXICILLIN', 180, 180, 2); cut('m4', 'x', 240, 240, 2); fill('m4', 'x', 240, 3);
  window.__demo.seedCollection('txs', rows);
});
await page.getByRole('button', { name: '⚖️ เบิกเข้าชั้น เทียบ จ่ายจริง' }).click(); await page.waitForTimeout(1300);
await page.locator('.rc-chips button', { hasText: 'ทั้งหมด' }).click(); await page.waitForTimeout(600); await scrollMain(230); await shot('15h-refill-check');
// --- 💰 ราคายาและบริษัท (invented prices and makers)
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.getByRole('button', { name: '💰 ราคายาและบริษัท' }).click(); await page.waitForTimeout(1200); await scrollMain(230); await shot('15i-prices');
// --- 📈 สถิติการใช้ยา (invented figures: one file a day, more on weekdays)
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.evaluate(() => {
  const D = 86400000, rows = [], per = { m1: 100, m2: 300, m3: 173, m4: 87, m5: 113, m6: 93 }, today = Math.floor((Date.now() + 7 * 3600000) / D);
  for (let n = 1; n <= 85; n++) { const iso = new Date((today - n) * D).toISOString().slice(0, 10), wd = new Date((today - n) * D).getUTCDay(); for (const [id, q] of Object.entries(per)) rows.push({ id: 'us' + n + id, type: 'reconcile_hosxp', medId: id, name: id, qty: -Math.round(q * (wd === 0 || wd === 6 ? 0.35 : 1.2 + ((n * 7) % 5) / 12)), coveredFrom: iso, coveredTo: iso, unit: 'เม็ด', by: 'x', ts: Date.now() - (n - 1) * D - 3600000 }); }
  window.__demo.seedCollection('txs', rows);
});
await page.getByRole('button', { name: '📈 สถิติการใช้ยา' }).click(); await page.waitForSelector('[data-testid=usage-row]'); await page.waitForTimeout(1200); await shot('15j-usage');
// --- 🏆 ผลการใช้แอป (invented figures: the files above plus a refill, a count, goods in and a return every few days; the older a file, the more lines the shelf could not cover)
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.evaluate(() => {
  const D = 86400000, rows = [], per = { m1: 100, m2: 300, m3: 173, m4: 87, m5: 113, m6: 93 }, ids = Object.keys(per), today = Math.floor((Date.now() + 7 * 3600000) / D);
  const add = (n, type, medId, qty, more = {}) => rows.push({ id: 'ar' + rows.length, type, medId, name: medId, qty, unit: 'เม็ด', by: 'x', ts: Date.now() - n * D, ...more });
  for (let n = 1; n <= 85; n++) {
    const iso = new Date((today - n) * D).toISOString().slice(0, 10), wd = new Date((today - n) * D).getUTCDay();
    ids.forEach((id, i) => { const q = Math.round(per[id] * (wd === 0 || wd === 6 ? 0.2 : 0.75)); add(n - 1, 'reconcile_hosxp', id, (n * 5 + i * 7) % 60 < n / 5 || (i > 3 && n < 31 && n % 2) ? -Math.round(q / 2) : -q, { reportedQty: q, coveredFrom: iso, coveredTo: iso }); });
    const at = (k) => ids[k % (n > 31 ? 6 : 4)]; // nobody enters what happens in cabinet D this month
    if (wd % 6) { add(n, 'transfer_to_floor', at(n), 300); add(n, 'transfer_to_floor', at(n + 2), 200); add(n, 'count', at(n + 1), n % 3 ? 0 : 12); }
    if (n % 14 === 5) ids.forEach((id) => add(n, 'receive_from_central', id, 2500));
    if (n % 4 === 1) add(n, 'return', ids[n % 6], 20 + n % 9);
  }
  window.__demo.seedCollection('txs', rows);
  // how well the Max set each week did: invented, getting better
  const mon = today - ((today + 3) % 7), iso = (d) => new Date(d * D).toISOString().slice(0, 10), ok = [97, 95, 96, 92, 90, 91, 84, 80, 76, 71, 69, 66];
  window.__demo.seedDoc('meta/parHistory', { since: iso(mon - 21), max: '{}', weeks: JSON.stringify([[0, 0], ...ok.map((v) => [v, 100])].map((shelf, i) => ({ w: iso(mon - i * 7), shelf, sub: i < 4 ? [0, 0] : [shelf[0] - 5, 100], value: [52000 - i * 700, 148000 - i * 2600] })).reverse()) });
});
await page.getByRole('button', { name: '🏆 ผลการใช้แอป' }).click(); await page.waitForSelector('[data-testid=results-steps]'); await page.waitForTimeout(1200);
await shot('15k-results');
await page.evaluate(() => { const c = document.querySelector('[data-testid=results-steps]').nextElementSibling; c.style.scrollMarginTop = '96px'; c.scrollIntoView({ block: 'start' }); }); await page.waitForTimeout(400); await shot('15l-results-trend');
// --- 📥 สมุดรับยาจากคลัง (the same invented figures, each delivery under an invented slip number; one drug nobody ever received)
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.evaluate(() => { const D = window.__demo, days = [];
  D.seedCollection('txs', D.dump('txs').filter((t) => !(t.type === 'receive_from_central' && t.medId === 'm5')).map((t) => { if (t.type !== 'receive_from_central') return t;
    const day = Math.floor(t.ts / 864e5); if (!days.includes(day)) days.push(day); const i = days.indexOf(day), k = Number(t.medId.slice(1));
    return { ...t, qty: 900 + k * 150, ts: t.ts - (t.ts % 864e5) + 3.2 * 36e5, to: 'substock', by: i % 2 ? 'จพ.ตัวอย่าง' : 'ภก.ตัวอย่าง', note: 'ใบเบิก ' + (7099050 - i * 13) + ' · lot T' + (70000 + i * 31 + k) + ' exp 31 ' + (k % 2 ? 'ส.ค.' : 'ธ.ค.') + ' 72 · ' + (2 + k) + ' กล่อง' }; })); });
await page.getByRole('button', { name: '📥 สมุดรับยาจากคลัง' }).click(); await page.waitForSelector('[data-testid=dash-kind-quarter]'); await page.click('[data-testid=dash-kind-quarter]');
// in the first days of a quarter nothing has come in it yet: the one before
await page.waitForSelector('[data-testid=goods-receipt]', { timeout: 4000 }).catch(() => page.locator('[data-testid=dash-period]').evaluate((el) => el.options[1].value).then((v) => page.selectOption('[data-testid=dash-period]', v)));
await page.waitForSelector('[data-testid=goods-receipt]'); await page.waitForTimeout(1500);
await page.locator('[data-testid=goods-receipt]').first().click(); await page.waitForTimeout(500); await scrollMain(0); await shot('15m-goods-in');
// --- 🧪 ทดสอบ Min/Max ย้อนหลัง: how well the Max did, week by week
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.getByRole('button', { name: '🧪 ทดสอบ Min/Max ย้อนหลัง' }).click(); await page.waitForSelector('[data-testid=par-history]'); await page.locator('[data-testid=par-history] summary').click(); await page.waitForTimeout(1200);
await page.evaluate(() => { const c = document.querySelector('[data-testid=par-history]'); c.style.scrollMarginTop = '96px'; c.scrollIntoView({ block: 'start' }); }); await shot('15n-par-history');
// --- 📊 แดชบอร์ดคืนยา (ผู้บริหาร): ปีงบประมาณ + ไตรมาส
await more('รายงานและ Export');
if (await page.locator('.rpt-bar[aria-expanded=false]').isVisible()) await page.click('.rpt-bar');
await page.getByRole('button', { name: '📊 แดชบอร์ดคืนยา (ผู้บริหาร)' }).click(); await page.waitForTimeout(1200);
await page.evaluate(() => document.querySelector('[data-testid=returns-dash]')?.scrollIntoView({ block: 'start' })); await shot('15b-returns-dash');
await page.evaluate(() => document.querySelector('[data-testid=dash-trend]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(1300); await shot('15f-returns-dash-trend');
await page.evaluate(() => document.querySelector('[data-testid=dash-reasons]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(900); await shot('15g-returns-dash-reasons');
await page.evaluate(() => document.querySelector('[data-testid=dash-rate]')?.scrollIntoView({ block: 'start' })); await shot('15e-returns-dash-rate');
await page.evaluate(() => document.querySelector('[data-testid=dash-cats]')?.scrollIntoView({ block: 'start' })); await shot('15c-returns-dash-detail');
await page.evaluate(() => document.querySelector('[data-testid=dash-meds]')?.scrollIntoView({ block: 'start' })); await shot('15d-returns-dash-meds');
// --- นับสต็อก: เตือนเลขผิดที่ (เลขเป็นของ substock แต่นับหน้างาน)
await more('นับสต็อกหน้างาน และ substock');
await page.locator('main .chip:text-is("ทั้งหมด")').first().click(); await page.waitForTimeout(500); // the screen opens on what should be counted first
await page.getByLabel('จำนวนกล่องที่นับได้ AMLODIPINE 10 mg เม็ด').first().fill('13');
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('[data-testid=entry-warn]')?.scrollIntoView({ block: 'center' }));
await shot('12b-count-warn');
// --- นับ substock: the same screen in the substock colour, one row typed (pending badge + floating save bar)
await page.click('[data-testid=loc-sub]'); await page.waitForTimeout(600);
await page.getByLabel(/^จำนวน(กล่อง)?ที่นับได้ AMLODIPINE 10 mg เม็ด/).first().fill('12'); await page.getByLabel('จำนวนที่เหลือนอกกล่องที่นับได้ AMLODIPINE 10 mg เม็ด').first().fill('90');
await page.waitForTimeout(500); await scrollMain(0); await shot('12c-count-sub');
await page.click('[data-testid=loc-floor]'); await page.waitForTimeout(500); await page.getByLabel(/^จำนวน(กล่อง)?ที่นับได้ AMLODIPINE 10 mg เม็ด/).first().fill(''); await page.click('[data-testid=first-chip]'); await page.waitForTimeout(700);
await page.evaluate(() => document.querySelector('[data-testid=filter-row]')?.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await shot('12d-count-first');
await page.click('[data-testid=walk-start]'); await page.waitForTimeout(700); await page.locator('.cw-in input').first().fill('2'); await page.waitForTimeout(500); await shot('12e-count-walk');
await page.locator('.cw-in input').first().fill(''); await page.click('[role=dialog] [aria-label="ปิด"]'); await page.waitForTimeout(500);
// --- computer: side menu + columns (saved at 1x — a 2x desktop shot would be three times the size of the others)
await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(500);
await nav('หน้าหลัก'); await page.waitForTimeout(900); await scrollMain(0); await page.waitForTimeout(500);
await page.screenshot({ path: path.join(out, '02c-home-wide.jpg'), type: 'jpeg', quality: 84, scale: 'css' }); console.log('saved 02c-home-wide');
await page.setViewportSize({ width: SHOT_W, height: 844 });
console.log('listeners:', JSON.stringify(await demo(() => window.__demo.listenerPaths())));
if (errors.length) console.log('page errors:', errors.slice(0, 5));
await browser.close();
