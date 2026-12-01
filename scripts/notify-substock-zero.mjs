#!/usr/bin/env node
// On-demand LINE message (MOPH Notify) for drugs whose SUBSTOCK is 0, started by the "ส่งแจ้งเตือน LINE" buttons on the app's home screen
// (the app asks GitHub to run .github/workflows/substock-zero-notify.yml). Two wordings, chosen by the person who presses the button:
//   MODE=emergency → "ยาหมดแล้ว ต้องเบิกฉุกเฉิน"      MODE=cycle → "ถึงรอบเบิกแล้ว รีบนำยาเข้า substock"
// Same drug list for both: active, uses substock, not on stock-hold, par > 0, and the lots with qty > 0 add up to 0.
// The admin's category choice (meta/settings.lineNotifyCategories) applies here too. Nothing is sent when there is nothing to report.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { APP_URL, sendIfConfigured } from './moph-notify.mjs';
import { filterMedsByCategories } from './notify-low-stock.mjs';

const BKK = 7 * 3600000;
const ROWS_PER_CARD = 12;
const MAX_CARDS = 3;

const MODES = {
  emergency: { icon: '🚨', title: 'ยา substock หมดแล้ว — ต้องเบิกฉุกเฉิน', sub: 'ขอเบิกจากคลังใหญ่แบบฉุกเฉิน ไม่ต้องรอรอบเบิกปกติ', c1: '#FF1744', c2: '#8E0000', soft: '#FFEBEE', ink: '#B71C1C', tip: 'ขอเบิกฉุกเฉินจากคลังใหญ่ทันที เมื่อยาเข้าให้รับเข้า substock ในแอป' },
  cycle: { icon: '📦', title: 'ถึงรอบเบิกแล้ว — รีบนำยาเข้า substock', sub: 'ยาเหล่านี้ substock เป็น 0 — เมื่อยามาถึงให้รีบรับเข้า', c1: '#FFA040', c2: '#E65100', soft: '#FFF3E0', ink: '#BF360C', tip: 'เมื่อยาจากคลังใหญ่มาถึง ให้รีบรับเข้า substock ในแอปเพื่อไม่ให้หน้างานขาดยา' },
};

const isOnStockHold = (m) => typeof m.outOfStockSince === 'number';

/** Pure: the drugs to report (substock sum 0), HAD first, then the emptiest shelf first. */
export function zeroSubstockMeds(meds, lots) {
  const sum = new Map();
  for (const l of lots) if (l.qty > 0) sum.set(l.medId, (sum.get(l.medId) || 0) + l.qty);
  return meds
    .filter((m) => m.active && !m.noSubstock && !isOnStockHold(m) && (m.parSub || 0) > 0 && !(sum.get(m.id) > 0))
    .map((m) => ({ id: m.id, name: m.name, unit: m.unit || '', bin: m.binSub || m.bin || '', floor: m.floor || 0, had: !!m.had, parSub: m.parSub || 0 }))
    .sort((a, b) => (b.had ? 1 : 0) - (a.had ? 1 : 0) || a.floor - b.floor || a.name.localeCompare(b.name));
}

const grad = (c1, c2) => ({ type: 'linearGradient', angle: '135deg', startColor: c1, endColor: c2 });
const nf = (n) => Math.round(n).toLocaleString('en-US');

export function buildSubstockZeroFlex(items, mode = 'emergency', { scope = '', now = Date.now() } = {}) {
  const t = MODES[mode] || MODES.emergency;
  const when = new Date(now + BKK).toISOString().slice(11, 16);
  const shownTotal = Math.min(items.length, ROWS_PER_CARD * MAX_CARDS);
  const chunks = [];
  for (let i = 0; i < shownTotal; i += ROWS_PER_CARD) chunks.push(items.slice(i, Math.min(i + ROWS_PER_CARD, shownTotal)));
  const bubbles = chunks.map((chunk, ci) => {
    const body = chunk.map((r) => ({ type: 'box', layout: 'vertical', margin: 'md', paddingAll: '8px', backgroundColor: t.soft, cornerRadius: '10px', spacing: 'xs', contents: [
      { type: 'text', text: (r.had ? '⚠ ' : '') + r.name, size: 'sm', weight: 'bold', wrap: true, color: '#12211A' },
      { type: 'text', text: `substock 0 / par ${nf(r.parSub)} · หน้างานเหลือ ${nf(r.floor)} ${r.unit}${r.bin ? ' · 📍' + r.bin : ''}`, size: 'xxs', color: t.ink, wrap: true },
    ] }));
    if (ci === chunks.length - 1 && items.length > shownTotal) body.push({ type: 'text', text: `…และอีก ${items.length - shownTotal} รายการ — ดูทั้งหมดในแอป`, size: 'xs', color: '#8A918B', margin: 'md', wrap: true });
    return {
      type: 'bubble', size: 'mega',
      header: { type: 'box', layout: 'vertical', paddingAll: '14px', background: grad(t.c1, t.c2), contents: [
        { type: 'text', text: `${t.icon} ${t.title}`, color: '#FFFFFF', weight: 'bold', size: 'md', wrap: true },
        { type: 'text', text: `${items.length} รายการ · ${t.sub}`, color: '#FFFFFFD9', size: 'xs', wrap: true, margin: 'xs' },
        { type: 'text', text: `ส่งเมื่อ ${when} น.${scope ? ' · เฉพาะหมวด: ' + scope : ''}${chunks.length > 1 ? ` · การ์ด ${ci + 1}/${chunks.length}` : ''}`, color: '#FFFFFFB3', size: 'xxs', wrap: true, margin: 'xs' },
      ] },
      body: { type: 'box', layout: 'vertical', paddingAll: '12px', contents: [
        ...(ci === 0 ? [{ type: 'text', text: t.tip, size: 'xs', color: '#455A64', wrap: true }] : []),
        ...body,
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', color: '#007371', height: 'sm', action: { type: 'uri', label: 'เปิดแอปสต็อกยา', uri: APP_URL } }] },
    };
  });
  return {
    type: 'flex',
    altText: `${t.icon} ${t.title} (${items.length} รายการ)`.slice(0, 400),
    contents: bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles },
  };
}

export async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const mode = process.env.MODE === 'cycle' ? 'cycle' : 'emergency';
  const keyJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!keyJson) { console.error('FIREBASE_SERVICE_ACCOUNT_KEY env var is not set.'); process.exit(1); }
  initializeApp({ credential: cert(JSON.parse(keyJson)) });
  const db = getFirestore();
  const [medSnap, lotSnap, settingsSnap] = await Promise.all([
    db.collection('meds').get(),
    db.collection('lots').where('qty', '>', 0).get(),
    db.doc('meta/settings').get().catch(() => null),
  ]);
  const allMeds = medSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const lots = lotSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const settings = settingsSnap && typeof settingsSnap.data === 'function' ? (settingsSnap.data() || {}) : {};
  const { meds, scope } = filterMedsByCategories(allMeds, settings.lineNotifyCategories);
  const items = zeroSubstockMeds(meds, lots);
  console.log(`Mode ${mode} · ${items.length} drug(s) with substock 0${scope ? ' (categories: ' + scope + ')' : ''}`);
  if (!items.length) { console.log('Nothing to report — no message sent.'); return; }
  const flex = buildSubstockZeroFlex(items, mode, { scope });
  if (dryRun) { console.log(items.map((r) => '• ' + r.name).join('\n') + `\n(--dry-run — ${JSON.stringify(flex).length} bytes, not sending)`); return; }
  await sendIfConfigured([flex], process.env, { required: true });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error('Substock-zero notify failed:', err); process.exit(1); });
}
