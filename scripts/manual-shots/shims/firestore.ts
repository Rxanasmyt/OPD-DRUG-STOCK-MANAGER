// A small Firestore that lives in this page's memory: documents, live queries, batches, transactions. It never opens a connection. Two builds use it in place of
// the real library: the manual's screenshots (vite.manual.config.ts) and the practice site (vite.demo.config.ts). It is filled through window.__demo.
type Data = Record<string, unknown>;
interface Filter { f: string; op: string; v: unknown }
interface Ref { path: string; id: string; filters?: Filter[]; sort?: { by: string; dir: string }[]; max?: number | undefined }
interface Listener { path: string; answer: () => void }
interface Demo {
  seedCollection: (path: string, rows: Data[]) => void; fireCollection: (path: string, rows: Data[]) => void;
  seedDoc: (path: string, data: Data | null) => void; fireDoc: (path: string, data: Data | null) => void;
  hasListener: (path: string) => boolean; listenerPaths: () => string[];
  dump: (path: string) => (Data & { id: string })[];
  /** Everything there is, and putting it back: how the practice site survives a reload. */
  save: () => Record<string, Record<string, Data>>; load: (all: Record<string, Record<string, Data>>) => void;
  /** Called after every write the app makes. */
  onWrite?: () => void;
}
const w = window as unknown as { __demo: Demo };
const d = (w.__demo = w.__demo || ({} as Demo));

const colls = new Map<string, Map<string, Data>>();
const listeners: Listener[] = [];
let auto = 0;
const run = Math.random().toString(36).slice(2, 8); // ids stay apart from those made before a reload
const cut = (path: string): [string, string] => { const i = path.lastIndexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; };
const ref = (path: string): Ref => ({ path, id: cut(path)[1] });
const isDoc = (path: string) => path.split('/').length % 2 === 0;
const read = (path: string): Data | null => { const [c, id] = cut(path); return colls.get(c)?.get(id) ?? null; };
const put = (path: string, data: Data | null) => {
  const [c, id] = cut(path);
  let rows = colls.get(c); if (!rows) { rows = new Map(); colls.set(c, rows); }
  if (data) rows.set(id, data); else rows.delete(id);
};
const deep = (data: Data, field: string): unknown => (field in data ? data[field] : field.split('.').reduce<unknown>((o, k) => (o as Data | undefined)?.[k], data));

function docSnap(path: string) {
  const data = read(path);
  return { exists: () => data !== null, id: cut(path)[1], ref: ref(path), data: () => (data ? { ...data } : undefined), get: (f: string) => (data ? deep(data, f) : undefined), metadata: { fromCache: false, hasPendingWrites: false } };
}
const less = (a: unknown, b: unknown) => ((a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0);
const holds = (x: unknown, { op, v }: Filter): boolean => {
  if (x === undefined || (x === null && v !== null)) return false;
  switch (op) {
    case '==': return x === v;
    case '!=': return x !== v;
    case '>': return less(x, v) > 0;
    case '>=': return less(x, v) >= 0;
    case '<': return less(x, v) < 0;
    case '<=': return less(x, v) <= 0;
    case 'in': return (v as unknown[]).includes(x);
    case 'array-contains': return Array.isArray(x) && x.includes(v);
    default: throw new Error('practice store: unknown filter ' + op);
  }
};
function querySnap(q: Ref) {
  let rows = [...(colls.get(q.path) ?? new Map<string, Data>())];
  const val = ([id, data]: [string, Data], f: string) => (f === '__name__' ? id : deep(data, f));
  for (const f of q.filters ?? []) rows = rows.filter((r) => holds(val(r, f.f), f));
  for (const s of q.sort ?? []) rows = rows.filter((r) => val(r, s.by) !== undefined);
  if (q.sort?.length) rows.sort((a, b) => { for (const s of q.sort!) { const c = less(val(a, s.by), val(b, s.by)); if (c) return s.dir === 'desc' ? -c : c; } return less(a[0], b[0]); });
  if (q.max) rows = rows.slice(0, q.max);
  const docs = rows.map(([id, data]) => ({ id, exists: () => true, data: () => ({ ...data }), get: (f: string) => deep(data, f), ref: ref(q.path + '/' + id), metadata: { fromCache: false, hasPendingWrites: false } }));
  return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn: (x: unknown) => void) => docs.forEach(fn), docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
}
/** One answer per listener, once everything of a write is in place. */
const tell = (touched: ReadonlySet<string>) => { for (const l of listeners.slice()) if (touched.has(l.path) && listeners.includes(l)) l.answer(); };

d.seedCollection = (path, rows) => { colls.set(path, new Map(rows.map((r, i) => { const { id, ...data } = r as { id?: string }; return [id ?? path + '-' + i, data]; }))); };
d.fireCollection = (path, rows) => { d.seedCollection(path, rows); tell(new Set([path])); };
d.seedDoc = (path, data) => put(path, data);
d.fireDoc = (path, data) => { put(path, data); tell(new Set([path])); };
d.hasListener = (path) => listeners.some((l) => l.path === path);
d.listenerPaths = () => listeners.map((l) => l.path);
d.dump = (path) => [...(colls.get(path) ?? [])].map(([id, data]) => ({ id, ...data }));
d.save = () => Object.fromEntries([...colls].map(([c, rows]) => [c, Object.fromEntries(rows)]));
d.load = (all) => { colls.clear(); for (const [c, rows] of Object.entries(all)) colls.set(c, new Map(Object.entries(rows))); };

const path = (a: unknown, segs: string[]) => [(a as Ref | undefined)?.path, ...segs].filter(Boolean).join('/');
export const collection = (a: unknown, ...segs: string[]) => ref(path(a, segs));
export const doc = (a: unknown, ...segs: string[]) => ref(segs.length ? path(a, segs) : path(a, ['auto' + run + ++auto]));
export const where = (f: string, op: string, v: unknown) => ({ f, op, v });
export const orderBy = (by: string, dir = 'asc') => ({ by, dir });
export const limit = (n: number) => ({ n });
export const documentId = () => '__name__';
export const query = (base: Ref, ...clauses: unknown[]): Ref => {
  const cs = clauses as (Partial<Filter> & { by?: string; dir?: string; n?: number })[];
  return {
    ...base, filters: [...(base.filters ?? []), ...(cs.filter((c) => c.f) as Filter[])],
    sort: [...(base.sort ?? []), ...(cs.filter((c) => c.by) as { by: string; dir: string }[])], max: cs.find((c) => c.n)?.n ?? base.max,
  };
};
export const onSnapshot = (target: Ref, a: unknown, b?: unknown) => {
  const cb = (typeof a === 'function' ? a : b) as (s: unknown) => void, single = isDoc(target.path);
  const entry: Listener = { path: target.path, answer: () => cb(single ? docSnap(target.path) : querySnap(target)) };
  listeners.push(entry);
  // What is filled in already answers at once, like the real library's own cache; the rest answers when it is.
  if (colls.has(single ? cut(target.path)[0] : target.path) && (!single || read(target.path))) setTimeout(() => { if (listeners.includes(entry)) entry.answer(); }, 0);
  return () => { const i = listeners.indexOf(entry); if (i >= 0) listeners.splice(i, 1); };
};
export const getDoc = async (t: Ref) => docSnap(t.path);
export const getDocs = async (t: Ref) => querySnap(t);
export const getCountFromServer = async (t: Ref) => ({ data: () => ({ count: querySnap(t).size }) });

const INC = Symbol('inc'), DEL = Symbol('del'), UNION = Symbol('union');
type Mark = { [INC]?: number; [UNION]?: unknown[] };
const isMap = (v: unknown): v is Data => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && !(INC in v) && !(UNION in v);
/** What a field holds after `v` is written over `had`. */
const settle = (had: unknown, v: unknown, merge: boolean): unknown => {
  if (v && typeof v === 'object' && INC in v) return Number(had ?? 0) + (v as Mark)[INC]!;
  if (v && typeof v === 'object' && UNION in v) { const old = Array.isArray(had) ? had : [], seen = new Set(old.map((x) => JSON.stringify(x))); return [...old, ...(v as Mark)[UNION]!.filter((x) => !seen.has(JSON.stringify(x)))]; }
  if (!isMap(v)) return v;
  const out: Data = merge && isMap(had) ? { ...had } : {};
  for (const [k, x] of Object.entries(v)) { if ((x as unknown) === DEL) delete out[k]; else if (x !== undefined) out[k] = settle(merge ? out[k] : undefined, x, merge); }
  return out;
};
type Write = { path: string; data: Data | null; how: 'set' | 'merge' | 'update' };
function applyWrites(writes: Write[]) {
  const touched = new Set<string>();
  for (const { path: p, data, how } of writes) {
    if (!data) put(p, null);
    else if (how !== 'update') put(p, settle(how === 'merge' ? read(p) ?? {} : {}, data, how === 'merge') as Data);
    else {
      const next: Data = { ...(read(p) ?? {}) };
      for (const [k, v] of Object.entries(data)) { // a dot is a way into a map: lines.<medId>.receivedQty
        const parts = k.split('.'), last = parts.pop()!;
        let o = next;
        for (const q of parts) { o[q] = { ...((o[q] as Data | undefined) ?? {}) }; o = o[q] as Data; }
        if ((v as unknown) === DEL) delete o[last]; else o[last] = settle(o[last], v, false);
      }
      put(p, next);
    }
    touched.add(p); touched.add(cut(p)[0]);
  }
  tell(touched);
  d.onWrite?.();
}
const writer = (out: Write[]) => ({
  set: (t: Ref, data: Data, o?: { merge?: boolean }) => { out.push({ path: t.path, data, how: o?.merge ? 'merge' : 'set' }); },
  update: (t: Ref, data: Data) => { out.push({ path: t.path, data, how: 'update' }); },
  delete: (t: Ref) => { out.push({ path: t.path, data: null, how: 'set' }); },
});
export const addDoc = async (c: Ref, data: Data) => { const t = doc(c); applyWrites([{ path: t.path, data, how: 'set' }]); return t; };
export const updateDoc = async (t: Ref, data: Data) => applyWrites([{ path: t.path, data, how: 'update' }]);
export const setDoc = async (t: Ref, data: Data, o?: { merge?: boolean }) => applyWrites([{ path: t.path, data, how: o?.merge ? 'merge' : 'set' }]);
export const writeBatch = () => { const out: Write[] = []; return { ...writer(out), commit: async () => applyWrites(out) }; };
let last: Promise<unknown> = Promise.resolve();
/** One after the other, like the server makes them look: what a transaction has read cannot change under it. */
export const runTransaction = (_db: unknown, fn: (t: unknown) => unknown) => { const mine = last.then(() => transact(fn)); last = mine.catch(() => undefined); return mine; };
const transact = async (fn: (t: unknown) => unknown) => {
  const lag = (window as unknown as { __lag?: number }).__lag; if (lag) await new Promise((r) => setTimeout(r, lag * (0.6 + Math.random() * 0.8))); // a network, for timing
  const out: Write[] = [];
  const r = await fn({ get: async (t: Ref) => docSnap(t.path), ...writer(out) });
  applyWrites(out);
  return r;
};
export const increment = (n: number) => ({ [INC]: n });
export const arrayUnion = (...v: unknown[]) => ({ [UNION]: v });
export const deleteField = () => DEL;
export const serverTimestamp = () => Date.now();
export const waitForPendingWrites = async () => undefined;
export const disableNetwork = async () => undefined;
export const enableNetwork = async () => undefined;
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const getFirestore = () => ({});
export type DocumentReference = Ref; export type DocumentSnapshot = unknown; export type FirestoreError = Error; export type Unsubscribe = () => void; export type Query = Ref;
