// The second file of the PDF reader, when the browser could not load it by itself.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ownPdfWorker } from './whSlip';
import { readerLost } from './attach';

const answer = (body: string, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, text: async () => body })));
afterEach(() => vi.unstubAllGlobals());

describe('ownPdfWorker', () => {
  it('starts the reader from memory, as a script whatever type the server gave it', async () => {
    const made: { url: string; opt: unknown }[] = [], blobs: Blob[] = [];
    vi.stubGlobal('Worker', class { constructor(url: string, opt: unknown) { made.push({ url, opt }); } });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x'; } }));
    answer('/* reader */ export {};');
    await ownPdfWorker('/assets/pdf.worker.mjs');
    expect(made).toEqual([{ url: 'blob:x', opt: { type: 'module' } }]);
    expect(blobs[0]!.type).toBe('text/javascript');
  });
  it('a page instead of the reader, nothing, or a refusal reads as "the reader did not arrive", never as a broken file', async () => {
    for (const [body, ok] of [['<!doctype html><html>', true], ['\n <html>', true], ['', true], ['export {}', false]] as const) {
      answer(body, ok);
      const e = await ownPdfWorker('/x').then(() => null, (x: unknown) => x);
      expect(e, body).not.toBeNull(); expect(readerLost(e), body).toBe(true);
    }
  });
});
