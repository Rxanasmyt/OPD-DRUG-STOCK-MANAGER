import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fakeStore from '../scripts/manual-shots/shims/firestore';
import * as fakeAuth from '../scripts/manual-shots/shims/auth';
import * as fakeApp from '../scripts/manual-shots/shims/app';
import * as fakeFirebase from '../scripts/manual-shots/shims/firebase';
import * as realFirebase from '../src/firebase';
import { marked } from './paper';

vi.mock('firebase/app', () => import('../scripts/manual-shots/shims/app'));
vi.mock('firebase/auth', () => import('../scripts/manual-shots/shims/auth'));
vi.mock('firebase/firestore', () => import('../scripts/manual-shots/shims/firestore'));

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.|test-/.test(e.name) ? [join(dir, e.name)] : []));
const app = files('src').map((f) => ({ f, text: readFileSync(f, 'utf8') }));
const D = (window as unknown as { __demo: { dump: (p: string) => { id: string; [k: string]: unknown }[]; load: (a: object) => void; save: () => object } }).__demo;
const { collection, doc, query, where, orderBy, limit, getDocs, getDoc, setDoc, updateDoc, increment, arrayUnion, deleteField, onSnapshot, runTransaction, getCountFromServer } = fakeStore;

describe('practice site stays apart from the real one', () => {
  it('the real app knows nothing of the practice code', () => { for (const { f, text } of app) expect(text, f).not.toMatch(/from '[^']*(\/demo\/|manual-shots)|import\('[^']*(\/demo\/|manual-shots)/); });
  it('the in-page database offers every Firebase function the app uses', () => {
    const have: Record<string, object> = { 'firebase/app': fakeApp, 'firebase/auth': fakeAuth, 'firebase/firestore': fakeStore };
    for (const { f, text } of app) {
      if (f === join('src', 'firebase.ts')) continue;
      for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+'(firebase\/[a-z-]+)'/g)) {
        if (m[1]) continue;
        expect(have[m[3]!], f + ' uses ' + m[3]).toBeTruthy();
        for (const n of m[2]!.split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type '))) {
          const name = n.split(/\s+as\s+/)[0]!;
          if (!(name in have[m[3]!]!)) expect(new RegExp(`\\b${name}\\s*\\(`).test(text), `${f}: ${name} is missing in scripts/manual-shots/shims`).toBe(false); // a type needs no stand-in
        }
      }
    }
    for (const k of Object.keys(realFirebase)) expect(k in fakeFirebase, k).toBe(true);
  });
  it('the page lets nothing out, and the build takes no setting of the real one', () => {
    const page = readFileSync('demo/index.html', 'utf8'), conf = readFileSync('vite.demo.config.ts', 'utf8'), host = JSON.parse(readFileSync('firebase.demo.json', 'utf8')) as { hosting: { site: string; public: string } };
    expect(page).toContain("connect-src 'self' blob: data:;"); expect(page).toContain("default-src 'self'"); expect(page).not.toMatch(/https?:/);
    expect(conf).toContain("envPrefix: 'DEMO_'"); expect(conf).not.toMatch(/VitePWA/);
    expect([host.hosting.site, host.hosting.public]).toEqual(['opd-drug-stock-demo', 'dist-demo']); // never the real site
  });
  it('marks every printed form', () => {
    const h = marked('<html><body><p>ใบขอเบิก</p><script>var x="</body>"</script></body></html>');
    expect(h).toMatch(/ห้ามใช้จริง[\s\S]*<\/body><\/html>$/); expect(h).toContain('<script>var x="</body>"</script>');
  });
});

describe('in-page database', () => {
  beforeEach(() => D.load({}));
  const at = (id: string) => doc({}, 'c', id);
  it('filters, sorts, limits and counts as asked, in a live query too', async () => {
    const seen: string[][] = []; onSnapshot(query(collection({}, 'c'), where('n', '>', 1), orderBy('n', 'desc'), limit(2)), (s: unknown) => seen.push((s as { docs: { id: string }[] }).docs.map((d) => d.id)));
    for (const n of [1, 2, 3, 4]) await setDoc(at('d' + n), { n, t: n % 2 ? 'odd' : 'even' });
    expect(seen[seen.length - 1]).toEqual(['d4', 'd3']);
    expect((await getDocs(query(collection({}, 'c'), where('t', 'in', ['odd']), where('n', '<=', 3)))).docs.map((d) => d.id)).toEqual(['d1', 'd3']);
    expect((await getCountFromServer(query(collection({}, 'c'), where('t', '==', 'even')))).data().count).toBe(2);
  });
  it('merges maps deeply, follows dotted fields, adds, joins and deletes', async () => {
    await setDoc(at('x'), { a: { b: 1, c: 2 }, l: [1], gone: 1 });
    await setDoc(at('x'), { a: { b: increment(4) }, l: arrayUnion(1, 2), gone: deleteField() }, { merge: true });
    await updateDoc(at('x'), { 'a.c': increment(1), 'a.d.e': 9 });
    expect((await getDoc(at('x'))).data()).toEqual({ a: { b: 5, c: 3, d: { e: 9 } }, l: [1, 2] });
    await setDoc(at('x'), { z: 1 }); expect((await getDoc(at('x'))).data()).toEqual({ z: 1 });
  });
  it('runs transactions one after the other and leaves nothing of a failed one', async () => {
    await setDoc(at('x'), { n: 0 });
    const add = () => runTransaction({}, async (t) => { const tx = t as { get: (r: unknown) => Promise<{ data: () => { n: number } }>; update: (r: unknown, d: object) => void }; const n = (await tx.get(at('x'))).data().n; await Promise.resolve(); tx.update(at('x'), { n: n + 1 }); });
    await Promise.all([add(), add(), add()]);
    await expect(runTransaction({}, async (t) => { (t as { update: (r: unknown, d: object) => void }).update(at('x'), { n: 99 }); throw new Error('no'); })).rejects.toThrow('no');
    expect((await getDoc(at('x'))).data()).toEqual({ n: 3 });
  });
});
