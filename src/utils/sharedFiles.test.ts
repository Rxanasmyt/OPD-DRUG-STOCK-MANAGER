// Files shared to the app stay with it until they are opened, whatever loads the page again in between.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const entry = (name: string, at: number) => ({ headers: new Headers({ 'x-name': encodeURIComponent(name), 'x-at': String(at), 'content-type': 'application/pdf' }), blob: async () => new Blob([name]) });
let box: Map<string, ReturnType<typeof entry>> | null;
const store = { keys: async () => [...box!.keys()].map((url) => ({ url })), match: async (k: { url: string }) => box!.get(k.url), delete: async (k: string | { url: string }) => box!.delete(typeof k === 'string' ? k : k.url) };
const page = async () => { vi.resetModules(); return import('./sharedFiles'); }; // the app loaded afresh
const T = 1_800_000_000_000, names = (r: { files: File[] }) => r.files.map((f) => f.name);

beforeEach(() => {
  localStorage.clear(); box = new Map();
  vi.stubGlobal('caches', { has: async () => !!box, open: async () => store, delete: async () => { box = null; return true; } });
  Object.defineProperty(window, 'caches', { value: globalThis.caches, configurable: true });
});

describe('shared files', () => {
  it('shared one by one, each share loading the app again: the ones still waiting come back with the new one', async () => {
    box!.set('/a', entry('25.xls', T));
    let app = await page(), got = await app.takeSharedFiles(T + 1); expect(names(got)).toEqual(['25.xls']);
    app.sharedRead(); await app.doneWithShared(got.files[0]!); // opened
    box!.set('/b', entry('26.xls', T + 60000)); app = await page(); got = await app.takeSharedFiles(T + 60001); expect(names(got)).toEqual(['26.xls']);
    box!.set('/c', entry('27.xls', T + 90000)); app = await page(); got = await app.takeSharedFiles(T + 90001); expect(names(got)).toEqual(['26.xls', '27.xls']);
    expect(app.isParked(got.files[0]!)).toBe(true);
    expect(names(await app.takeSharedFiles(T + 90002))).toEqual([]); // not twice in one page
    for (const f of got.files) await app.doneWithShared(f);
    app = await page(); expect(names(await app.takeSharedFiles(T + 90003))).toEqual([]);
  });
  it('after an hour it is named instead of opened', async () => {
    box!.set('/a', entry('ใบเบิก.pdf', T));
    const app = await page(); expect(await app.takeSharedFiles(T + 3600000)).toEqual({ files: [], late: ['ใบเบิก.pdf'] });
    expect(box!.size).toBe(0);
  });
  it('a file that brings the page down is tried twice, never for ever; shares coming in quickly are no crash', async () => {
    box!.set('/a', entry('bad.pdf', T));
    for (const i of [1, 2]) expect(names(await (await page()).takeSharedFiles(T + i))).toEqual(['bad.pdf']);
    expect(await (await page()).takeSharedFiles(T + 3)).toEqual({ files: [], late: ['bad.pdf'] });
    for (let i = 1; i <= 5; i++) { box!.set('/s' + i, entry(i + '.xls', T + 1000 * i)); expect((await (await page()).takeSharedFiles(T + 1000 * i + 1)).files).toHaveLength(i); }
  });
  it('signing out by hand leaves nothing for the next person; the automatic sign-out keeps it', async () => {
    box!.set('/a', entry('a.pdf', T));
    const app = await page(); await app.takeSharedFiles(T); await app.leaveShared(true); expect(names(await app.takeSharedFiles(T))).toEqual(['a.pdf']);
    await app.leaveShared(false); expect(box).toBeNull();
  });
  it('the service worker keeps what is already waiting and never reuses a name', () => {
    const sw = readFileSync('public/sw-custom.js', 'utf8');
    expect(sw).not.toMatch(/caches\.delete/); expect(sw).toMatch(/'shared-' \+ at \+ '-'/);
  });
});
