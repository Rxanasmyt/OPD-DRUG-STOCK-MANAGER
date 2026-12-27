// Fake firebase/firestore for the screenshot build: in-memory docs/collections, live listeners, equality `where`.
// The driver script seeds it through window.__demo (seedCollection / fireCollection / fireDoc / seedDoc).
interface Ref { path: string; id: string; filters?: { f: string; op: string; v: unknown }[]; sort?: { by?: string; dir?: string } | undefined; max?: number | undefined }
type Row = { id: string; data: Record<string, unknown> };
const w = window as unknown as { __demo: Record<string, unknown> };
w.__demo = w.__demo || {};
const listeners: { path: string; cb: (s: unknown) => void }[] = [];
const docStore = new Map<string, Record<string, unknown> | null>();
const collStore = new Map<string, Row[]>();
let auto = 0;
const ref = (path: string): Ref => ({ path, id: path.split('/').pop() ?? path });

function collSnap(path: string) {
  const docs = (collStore.get(path) ?? []).map((r) => ({ id: r.id, data: () => r.data, ref: ref(path + '/' + r.id) }));
  return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn: (d: unknown) => void) => docs.forEach(fn), docChanges: () => [] };
}
function docSnap(path: string) {
  const data = docStore.get(path) ?? null;
  return { exists: () => data !== null, id: path.split('/').pop(), data: () => data ?? undefined, metadata: { fromCache: false } };
}
const d = w.__demo;
d.seedCollection = (path: string, rows: Record<string, unknown>[]) => {
  collStore.set(path, rows.map((r, i) => { const { id, ...data } = r as { id?: string }; return { id: id ?? path + '-' + i, data: data as Record<string, unknown> }; }));
  for (const r of collStore.get(path) ?? []) docStore.set(path + '/' + r.id, r.data);
};
d.fireCollection = (path: string, rows: Record<string, unknown>[]) => {
  (d.seedCollection as (p: string, r: Record<string, unknown>[]) => void)(path, rows);
  const snap = collSnap(path);
  for (const l of listeners) if (l.path === path) l.cb(snap);
};
d.seedDoc = (path: string, data: Record<string, unknown> | null) => { docStore.set(path, data); };
d.fireDoc = (path: string, data: Record<string, unknown> | null) => {
  docStore.set(path, data);
  for (const l of listeners) if (l.path === path) l.cb(docSnap(path));
};
d.hasListener = (path: string) => listeners.some((l) => l.path === path);
d.listenerPaths = () => listeners.map((l) => l.path);

export const collection = (_db: unknown, path: string) => ref(path);
export const doc = (a: unknown, ...segs: string[]) => {
  if (segs.length) return ref(segs.join('/'));
  return ref(((a as Ref | undefined)?.path ?? '') + '/auto' + (++auto));
};
export const query = (base: Ref, ...clauses: unknown[]) => {
  const cs = clauses as { f?: string; by?: string; dir?: string; n?: number }[];
  return { ...base, filters: [...(base.filters ?? []), ...(cs.filter((c) => c?.f) as { f: string; op: string; v: unknown }[])], sort: cs.find((c) => c?.by) ?? base.sort, max: cs.find((c) => c?.n)?.n ?? base.max };
};
export const where = (f: string, op: string, v: unknown) => ({ f, op, v });
export const orderBy = (by: string, dir = 'asc') => ({ by, dir });
export const limit = (n: number) => ({ n });
export const onSnapshot = (target: Ref, cb: (s: unknown) => void) => {
  const entry = { path: target.path, cb };
  listeners.push(entry);
  // collections that were already seeded answer immediately, like a real cache hit
  if (collStore.has(target.path)) setTimeout(() => cb(collSnap(target.path)), 0);
  else if (docStore.has(target.path)) setTimeout(() => cb(docSnap(target.path)), 0);
  return () => { const i = listeners.indexOf(entry); if (i >= 0) listeners.splice(i, 1); };
};
export const getDoc = async (t: Ref) => docSnap(t.path);
export const documentId = () => '__name__';
export const getDocs = async (t: Ref) => {
  let rows = (collStore.get(t.path) ?? []).map((r) => ({ ...r, data: { ...r.data, __name__: r.id } as Record<string, unknown> }));
  for (const f of t.filters ?? []) {
    if (f.op === 'array-contains') rows = rows.filter((r) => Array.isArray(r.data[f.f]) && (r.data[f.f] as unknown[]).includes(f.v));
    if (f.op === '==') rows = rows.filter((r) => r.data[f.f] === f.v);
    else if (['>', '>=', '<', '<='].includes(f.op)) rows = rows.filter((r) => { const x = r.data[f.f] as number, v = f.v as number; return x == null ? false : f.op === '>' ? x > v : f.op === '>=' ? x >= v : f.op === '<' ? x < v : x <= v; });
    else if (f.op === 'in') rows = rows.filter((r) => (f.v as unknown[]).includes(r.data[f.f]));
  }
  const by = t.sort?.by;
  if (by) { const k = (r: (typeof rows)[number]) => r.data[by] as number, sign = t.sort?.dir === 'desc' ? -1 : 1; rows = rows.filter((r) => r.data[by] !== undefined).sort((a, b) => sign * (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : a.id < b.id ? -1 : 1)); }
  if (t.max) rows = rows.slice(0, t.max);
  const docs = rows.map((r) => ({ id: r.id, data: () => { const { __name__: _n, ...x } = r.data; void _n; return x; }, ref: ref(t.path + '/' + r.id) }));
  return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn: (x: unknown) => void) => docs.forEach(fn) };
};
export const getCountFromServer = async (t: Ref) => ({ data: () => ({ count: (collStore.get(t.path) ?? []).length }) });
// Batch / transaction writes land in the in-memory store and answer the listeners once, on commit — so a screenshot taken after saving shows the new balance.
const INC = Symbol('inc'), DEL = Symbol('del'), UNION = Symbol('union');
type Write = { path: string; data: Record<string, unknown> | null; merge: boolean };
function applyWrites(writes: Write[]) {
  const touched = new Set<string>();
  for (const { path, data, merge } of writes) {
    const cut = path.lastIndexOf('/'), coll = path.slice(0, cut), id = path.slice(cut + 1);
    let next: Record<string, unknown> | null = null;
    if (data) {
      next = merge ? { ...(docStore.get(path) ?? {}) } : {};
      for (const [k, v] of Object.entries(data)) {
        if (merge && k.includes('.')) { // field path: lines.<medId>.receivedQty
          const parts = k.split('.'), last = parts.pop()!;
          let o = next;
          for (const q of parts) { o[q] = { ...((o[q] as Record<string, unknown> | undefined) ?? {}) }; o = o[q] as Record<string, unknown>; }
          o[last] = v && typeof v === 'object' && INC in v ? Number(o[last] ?? 0) + (v as { [INC]: number })[INC] : v;
        } else if (v === DEL) delete next[k];
        else if (v && typeof v === 'object' && INC in v) next[k] = Number(next[k] ?? 0) + (v as { [INC]: number })[INC];
        else if (v && typeof v === 'object' && UNION in v) { const had = (next[k] as unknown[] | undefined) ?? [], seen = new Set(had.map((x) => JSON.stringify(x))); next[k] = [...had, ...(v as { [UNION]: unknown[] })[UNION].filter((x) => !seen.has(JSON.stringify(x)))]; }
        else next[k] = v;
      }
    }
    docStore.set(path, next);
    const rows = collStore.get(coll);
    if (rows) {
      const at = rows.findIndex((r) => r.id === id);
      const copy = rows.slice();
      if (!next) { if (at >= 0) copy.splice(at, 1); } else if (at >= 0) copy[at] = { id, data: next }; else copy.push({ id, data: next });
      collStore.set(coll, copy);
      touched.add(coll);
    }
    for (const l of listeners.slice()) if (l.path === path) l.cb(docSnap(path));
  }
  for (const l of listeners.slice()) if (touched.has(l.path)) l.cb(collSnap(l.path));
}
const writer = (out: Write[]) => ({
  set: (t: Ref, data: Record<string, unknown>, o?: { merge?: boolean }) => { out.push({ path: t.path, data, merge: !!o?.merge }); },
  update: (t: Ref, data: Record<string, unknown>) => { out.push({ path: t.path, data, merge: true }); },
  delete: (t: Ref) => { out.push({ path: t.path, data: null, merge: false }); },
});
export const addDoc = async (c: Ref, data: Record<string, unknown>) => { const t = ref(c.path + '/auto' + (++auto)); applyWrites([{ path: t.path, data, merge: false }]); return t; };
export const updateDoc = async (t: Ref, data: Record<string, unknown>) => applyWrites([{ path: t.path, data, merge: true }]);
export const setDoc = async (t: Ref, data: Record<string, unknown>, o?: { merge?: boolean }) => applyWrites([{ path: t.path, data, merge: !!o?.merge }]);
d.dump = (path: string) => (collStore.get(path) ?? []).map((r) => ({ id: r.id, ...r.data }));
export const writeBatch = () => { const out: Write[] = []; return { ...writer(out), commit: async () => applyWrites(out) }; };
export const runTransaction = async (_db: unknown, fn: (t: unknown) => unknown) => {
  const lag = (window as unknown as { __lag?: number }).__lag; if (lag) await new Promise((r) => setTimeout(r, lag * (0.6 + Math.random() * 0.8))); // a network, for timing
  const out: Write[] = [];
  const r = await fn({ get: async (t: Ref) => docSnap(t.path), ...writer(out) });
  applyWrites(out);
  return r;
};
export const increment = (n: number) => ({ [INC]: n });
export const arrayUnion = (...v: unknown[]) => ({ [UNION]: v });
export const deleteField = () => DEL;
export const serverTimestamp = () => new Date();
export const waitForPendingWrites = async () => undefined;
export const disableNetwork = async () => undefined;
export const enableNetwork = async () => undefined;
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const getFirestore = () => ({});
export type DocumentReference = Ref; export type DocumentSnapshot = unknown; export type FirestoreError = Error; export type Unsubscribe = () => void; export type Query = Ref;
