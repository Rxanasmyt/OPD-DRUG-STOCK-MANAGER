// The manual's pictures of the practice site (demo/): part of `npm run manual:shots`, or on its own. Writes public/manual/20*.jpg (or SHOT_OUT).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dist = path.join(root, 'dist-demo');
const out = process.env.SHOT_OUT ? path.resolve(process.env.SHOT_OUT) : path.join(root, 'public', 'manual');
execSync('npx vite build -c vite.demo.config.ts', { cwd: root, stdio: 'ignore' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'th-TH', colorScheme: 'light', timezoneId: 'Asia/Bangkok' })).newPage();
await page.route('**/*', (r) => {
  const u = new URL(r.request().url()), f = path.join(dist, u.pathname === '/' ? 'index.html' : u.pathname);
  return u.host !== 'localhost' || !fs.existsSync(f) ? r.abort() : r.fulfill({ body: fs.readFileSync(f), contentType: types[path.extname(f)] || 'application/octet-stream' });
});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
const shot = async (name) => { await page.mouse.move(0, 0); await page.waitForTimeout(900); await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 82 }); console.log('saved', name); };
const press = (name, exact = true) => page.getByRole('button', { name, exact }).first().click();
await page.goto('http://localhost/'); await page.getByRole('heading', { name: 'ฝึกใช้งานแอปห้องยา' }).waitFor(); await shot('20-practice');
await press('เภสัชกร'); await page.getByRole('dialog', { name: 'บทฝึก' }).waitFor(); await shot('20b-practice-lessons');
await press('แนบไฟล์ตัวอย่างให้เลย'); await page.getByText('รายละเอียดไฟล์').waitFor(); await page.waitForTimeout(2500); await shot('20c-practice-app');
// Drugs that share a name: the practice data has Paracetamol as a tablet and as a syrup.
await page.reload(); await page.locator('nav button').first().waitFor(); await page.waitForTimeout(900); await page.keyboard.press('Escape'); await page.waitForTimeout(500); // still signed in
await page.locator('nav button').filter({ hasText: 'รับเข้า' }).first().click(); await page.waitForTimeout(700);
await page.locator('main input[placeholder*="ค้นหา"]').first().fill('paracetamol'); await page.waitForTimeout(700); await shot('02g-same-name');
await page.locator('main .row-interactive').filter({ hasText: 'SYRUP' }).first().click(); await page.locator('[data-testid=same-name]').waitFor(); await shot('02h-same-name-sheet');
if (errors.length) { console.log('page errors:', errors.slice(0, 5)); process.exitCode = 1; }
await browser.close();
