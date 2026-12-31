// Test double for the Firebase SDK surface AppContext.tsx uses. Loaded globally via
// vite.config.ts's test.setupFiles + this file's own vi.mock() calls below, so ANY test that
// imports AppContext (directly or via a screen) gets this instead of the real SDK — real
// onAuthStateChanged/onSnapshot/etc. would otherwise try to reach the actual production
// Firestore project this app's config points at (see src/firebase.ts's own comment: the
// config is public/non-secret, so nothing stops a test process from actually connecting).
// Never let a test suite talk to that project for real.
//
// Model: `onSnapshot`/`onAuthStateChanged` calls register a callback keyed by the collection/
// doc path string; this module exposes fireCollection()/fireDoc()/fireAuth() so a test can
// drive those callbacks itself and see how a screen reacts, with no real backend involved.
import { vi } from 'vitest';
import { waitFor } from '@testing-library/dom';

export type FakeDoc = { id: string; data: () => Record<string, unknown>; ref?: { path: string; id: string } };
type CollectionCb = (snap: { docs: FakeDoc[]; forEach: (fn: (d: FakeDoc) => void) => void }) => void;
type DocCb = (snap: { exists: () => boolean; id: string; data: () => Record<string, unknown> | undefined; metadata: { fromCache: boolean } }) => void;

interface Registered { path: string; cb: CollectionCb | DocCb; fail?: ((e: unknown) => void) | undefined }

const listeners: Registered[] = [];
let authListener: ((user: { uid: string } | null) => void) | null = null;

// A real doc/collection ref only needs to be an opaque, comparable token here — almost nothing
// in AppContext inspects its shape beyond `.path` (threaded through to onSnapshot/getDoc/etc.,
// all mocked below to key off that string instead of any real SDK internals) — except genLotCode
// (AppContext.tsx), which reads a freshly created lot ref's own `.id` to build a human-readable
// lot code. `.id` here is just the path's last segment, matching how the real SDK's DocumentReference
// exposes it.
function ref(path: string) { return { path, id: path.split('/').pop() ?? path }; }

// `doc(collection(db, 'x'))` (no id argument) auto-generates a new, unique doc reference in the
// real SDK — the mock below used to always resolve this to the same empty path/id for every call,
// which collapsed every "create a new doc" write in one commit onto the same fake path and gave
// genLotCode an empty `.id` to build a lot code from. A monotonic counter is enough here (tests
// don't need real Firestore-style random IDs, just distinct, non-empty ones).
let autoIdCounter = 0;
function autoId(): string { return 'auto-' + (++autoIdCounter); }

// Backing store for one-shot reads (getDoc/getDocs, and a transaction's own trx.get()) — a
// SEPARATE thing from the onSnapshot listeners above, since AppContext's live-correctness fixes
// (FEFO lot lookups, the last-admin guard, phantom-stock rechecks) specifically read fresh via
// getDoc/getDocs/trx.get rather than trusting the onSnapshot cache. Keyed by the same `.path`
// string every ref resolves to; query()/where() stay no-ops (see the firestore/firestore mock
// below), so a getDocs() against a collection returns whatever was seeded for that exact path
// regardless of the where() clause used — same "supply exactly the rows you want" philosophy
// fireCollection() already uses for onSnapshot, and the reason every test using this keeps its
// queries against one collection path scoped to a single med/id at a time.
const docStore = new Map<string, Record<string, unknown> | null>();
const collectionStore = new Map<string, { id: string; data: Record<string, unknown> }[]>();

export function resetFirebaseTestDouble() {
  keepWrites = false;
  listeners.length = 0;
  authListener = null;
  docStore.clear();
  collectionStore.clear();
  lastTransactionWrites = [];
  lastTransactionReads = [];
  allTransactionLogs = [];
  failTransactionCommitForPathPrefix = null; loseAnswer = false;
  batchWrites = [];
  autoIdCounter = 0;
}

/** Seeds what a one-shot `getDoc(doc(db, ...segments))` or a transaction's `trx.get(...)` on
 * that same path returns. `data: null` simulates the doc not existing (`snap.exists() === false`
 * ). Path is the segments joined with '/', matching how `doc()` is mocked below (e.g.
 * `seedDoc('meds/m1', {...})`, `seedDoc('users/u2', {...})`). */
export function seedDoc(path: string, data: Record<string, unknown> | null) {
  docStore.set(path, data);
}

/** Seeds what a one-shot `getDocs(query(collection(db, path), where(...)))` returns for that
 * collection path — the where()/query() wrapper is a no-op here (see the mock below), so this
 * is the ONLY thing that determines the result; it does not re-filter by whatever `where()`
 * arguments the real code passed. `rows` are plain objects, `id` becomes the doc id (a generated
 * one if omitted). */
export function seedCollection(path: string, rows: (Record<string, unknown> & { id?: string })[]) {
  collectionStore.set(path, rows.map((r, i) => {
    const { id, ...data } = r;
    return { id: id ?? `${path}-seed-${i}`, data };
  }));
}

function readSeededDoc(path: string) {
  const data = docStore.has(path) ? docStore.get(path) : undefined;
  return { exists: () => data != null, id: path.split('/').pop() ?? path, data: () => data ?? undefined };
}

// Recorded update()/set() calls from the MOST RECENT runTransaction() — replaced fresh on
// every call, not accumulated across several actions in one test, so a test can commit one
// action and immediately assert exactly what it wrote (which doc, what fields) without needing
// to hand-thread a spy through AppContext itself.
export type TrxWrite = { kind: 'update' | 'set'; path: string; data: Record<string, unknown> };
let lastTransactionWrites: TrxWrite[] = [];
export function getLastTransactionWrites(): TrxWrite[] {
  return lastTransactionWrites;
}

// Same idea as lastTransactionWrites, but for trx.get() calls — needed to verify a fix caps how
// many docs a transaction reads (not just what it writes), since a capped read set can still
// write exactly the same docs an uncapped one would have (see commitTransfer's FEFO-lot-read-cap
// regression test, AppContext.floorLots.test.tsx).
let lastTransactionReads: string[] = [];
export function getLastTransactionReads(): string[] {
  return lastTransactionReads;
}

// Every runTransaction() call this test has made so far, in order, each entry the SAME live
// reads/writes arrays getLastTransactionReads()/getLastTransactionWrites() track for that one
// call (so it's filled in by the time a test reads it, not just a snapshot taken at call time).
// Needed once a single commit action can legitimately open MORE THAN ONE transaction in
// sequence (e.g. commitReconcile's real floor deduction and its separate, best-effort floor-lot
// FEFO tracking — see that function's own "Bug fix (real incident, recurring...)" comment) —
// lastTransactionReads/Writes alone can only ever show the most recent of those, which isn't
// always the one a test actually needs to assert on.
export type TrxLog = { reads: string[]; writes: TrxWrite[] };
let allTransactionLogs: TrxLog[] = [];
export function getAllTransactionLogs(): TrxLog[] {
  return allTransactionLogs;
}

// Makes the NEXT runTransaction() call whose queued writes include a path starting with
// `pathPrefix` reject as a whole, as if firestore.rules had rejected one of those writes at
// commit time (same real-world shape as a malformed historical doc, or any other rules
// rejection — the SPECIFIC reason is never what these regression tests are proving; see
// commitReconcile's own floor-lot-tracking-decoupling regression, AppContext.floorLots.test.tsx,
// for why "which write failed" rather than "which call number failed" is the thing worth being
// able to simulate: a transaction's rules are evaluated for every queued read+write together at
// commit, not per individual trx.get()/update() call, so a real regression here has to be able
// to fail a transaction based on WHAT it tried to write, not WHEN it ran. One-shot — clears
// itself the moment it fires, same convention as vitest's own mockRejectedValueOnce.
// `times`: a real refusal refuses every time; what goes through utils/sendOnce is tried once more by itself, so failing it for good takes 2.
let failTransactionCommitForPathPrefix: string | null = null, failTimes = 1;
export function failNextTransactionCommitWritingPathPrefix(pathPrefix: string, times = 1) {
  failTransactionCommitForPathPrefix = pathPrefix; failTimes = times;
}

// The next runTransaction() that writes is saved, but its answer is lost: like the real SDK, the double then runs the function once more by itself, against the
// data as it now stands.
let loseAnswer = false;
export function loseNextTransactionAnswer() { loseAnswer = true; }
/** From here on a transaction's writes are what the next read finds, as on a server (off by default: most tests check one save against a fixed store). */
export function keepTransactionWrites() { keepWrites = true; }
let keepWrites = false;
function applyWrites(writes: TrxWrite[]) {
  for (const w of writes) {
    const next: Record<string, unknown> = { ...(w.kind === 'update' ? docStore.get(w.path) ?? {} : {}), ...w.data };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; // deleteField()
    seedDoc(w.path, next);
  }
}

// Same idea as lastTransactionWrites, for writeBatch() — AppContext's non-transactional bulk/
// delete paths (deleteMed, shareAllMeds, ...) use a plain writeBatch instead of runTransaction,
// which has no retry semantics to preserve here, so every update/delete/set across every
// writeBatch() call in a test just accumulates until resetFirebaseTestDouble() clears it —
// there's normally only one action's worth of batch calls per test anyway.
export type BatchWrite = { kind: 'update' | 'delete' | 'set'; path: string; data?: Record<string, unknown> };
let batchWrites: BatchWrite[] = [];
export function getLastBatchWrites(): BatchWrite[] {
  return batchWrites;
}

/** Simulates the given COLLECTION path's live data changing — drives every onSnapshot
 * callback registered for that exact path via onSnapshot(collection(db, path), ...).
 * `rows` are plain objects; `id` (if present) becomes the doc id, otherwise one is generated. */
export function fireCollection(path: string, rows: (Record<string, unknown> & { id?: string })[]) {
  const docs: FakeDoc[] = rows.map((r, i) => {
    const { id, ...data } = r;
    return { id: id ?? `${path}-${i}`, data: () => data };
  });
  const snap = { docs, forEach: (fn: (d: FakeDoc) => void) => docs.forEach(fn) };
  for (const l of listeners) if (l.path === path) (l.cb as CollectionCb)(snap);
}

/** The server ends the live list on this path with an error. As in the real SDK that listener is then dead: nothing reaches it any more. */
export function failListener(path: string) {
  const dead = listeners.filter((l) => l.path === path);
  for (const l of dead) { listeners.splice(listeners.indexOf(l), 1); l.fail?.(new Error('simulated listener failure')); }
}

/** Simulates the given DOCUMENT path's live data changing — drives every onSnapshot callback
 * registered for that exact path via onSnapshot(doc(db, ...segments), ...). Pass `data: null`
 * to simulate the doc not existing. `fromCache` defaults to false (a confirmed server read —
 * see AppContext.tsx's own comment on why that matters for its debounce logic). */
export function fireDoc(path: string, data: Record<string, unknown> | null, opts: { fromCache?: boolean } = {}) {
  const id = path.split('/').pop() ?? path;
  const snap = { exists: () => data !== null, id, data: () => data ?? undefined, metadata: { fromCache: !!opts.fromCache } };
  for (const l of listeners) if (l.path === path) (l.cb as DocCb)(snap);
}

/** Simulates Firebase Auth resolving to `user` (or null for signed-out) — drives whatever
 * onAuthStateChanged callback AppContext registered on mount. */
export function fireAuth(user: { uid: string } | null) {
  authListener?.(user);
}

/** True once something has called onSnapshot(collection/doc(db, path), ...) — AppContext only
 * subscribes to most collections (meds, lots, txs, ...) once `authStatus === 'signedIn'`, and
 * that flip happens through a real, async React state update (signInAs()'s own patch() calls
 * aren't wrapped in `act()`, since they're simulating an external Firestore callback, not a
 * user event) — so a test firing a collection snapshot immediately after signInAs() can easily
 * race ahead of the effect that actually registers the listener. `await waitFor(() =>
 * expect(hasListener('meds')).toBe(true))` before firing is the fix; see AdjustScreen.test.tsx
 * for the pattern. */
export function hasListener(path: string): boolean {
  return listeners.some((l) => l.path === path);
}

/** Full happy-path sign-in: fires the auth callback, then — once AppContext has actually
 * subscribed to it (a real async React state update sits between the two, see hasListener()'s
 * doc comment) — the resulting `users/{uid}` doc snapshot as an active user. This is the exact
 * two-step sequence AppContext.tsx's real auth/profile effects wait for. Await this; once it
 * resolves, `state.authStatus === 'signedIn'`. */
export async function signInAs(uid: string, profile: { role: string; name: string; username: string; dept?: string; active?: boolean }) {
  fireAuth({ uid });
  await waitFor(() => { if (!hasListener(`users/${uid}`)) throw new Error('not subscribed yet'); });
  fireDoc(`users/${uid}`, { ...profile, active: profile.active ?? true }, { fromCache: false });
}

vi.mock('../firebase', () => ({
  app: {},
  auth: { currentUser: { uid: 'u1' } },
  db: {},
  USERNAME_RE: /^[a-z0-9_.]{3,20}$/,
  normalizeUsername: (raw: string) => raw.trim().toLowerCase(),
  usernameToEmail: (u: string) => `${u.trim().toLowerCase()}@test.local`,
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: { uid: string } | null) => void) => {
    authListener = cb;
    return () => { authListener = null; };
  },
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updatePassword: vi.fn(async () => undefined),
  setPersistence: vi.fn(async () => undefined),
  browserLocalPersistence: {},
  browserSessionPersistence: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ref(path),
  doc: (dbOrColl: unknown, ...segs: string[]) => {
    if (segs.length) return ref(segs.join('/'));
    // Auto-id form: doc(collection(db, 'x')) — dbOrColl here is the collection ref itself.
    const collPath = (dbOrColl as { path?: string } | undefined)?.path ?? '';
    return ref(collPath + '/' + autoId());
  },
  // query/where/orderBy/limit are no-ops here — tests supply exactly the rows they want via
  // fireCollection()/fireDoc() rather than exercising real filter/sort logic (that's what
  // selectors.test.ts already covers at the unit level).
  query: (base: { path: string }) => base,
  where: () => ({}),
  documentId: () => '__name__',
  orderBy: () => ({}),
  limit: () => ({}),
  onSnapshot: (target: { path: string }, cb: CollectionCb | DocCb, fail?: (e: unknown) => void) => {
    const entry: Registered = { path: target.path, cb, fail };
    listeners.push(entry);
    return () => {
      const i = listeners.indexOf(entry);
      if (i >= 0) listeners.splice(i, 1);
    };
  },
  getDoc: vi.fn(async (target: { path: string }) => readSeededDoc(target.path)),
  // Bug fix (test-double fidelity): a real QueryDocumentSnapshot always carries its own `.ref`
  // back to the document it came from — several real write paths (mergeWardMeds/
  // mergeAllWardPairs' lot/floorLot reassignment, deleteMed's lot cleanup)
  // read that `.ref` directly off a getDocs() result instead of reconstructing doc(db, ...) by
  // hand, exactly as the real SDK encourages. Omitting it here meant any test seeding a
  // NON-EMPTY getDocs() result for one of those paths crashed with "Cannot read properties of
  // undefined (reading 'path')" the moment that code ran — this gap had simply never been
  // exercised because every prior test of those paths happened to seed an empty collection.
  getDocs: vi.fn(async (target: { path: string }) => {
    const rows = collectionStore.get(target.path) ?? [];
    const docs: FakeDoc[] = rows.map((r) => ({ id: r.id, data: () => r.data, ref: ref(target.path + '/' + r.id) }));
    return { docs, forEach: (fn: (d: FakeDoc) => void) => docs.forEach(fn) };
  }),
  // Mirrors getDocs' own seeded-rows source so a test can assert the exact count a real
  // getCountFromServer() aggregate query would report, without needing a second seeding path.
  getCountFromServer: vi.fn(async (target: { path: string }) => {
    const rows = collectionStore.get(target.path) ?? [];
    return { data: () => ({ count: rows.length }) };
  }),
  addDoc: vi.fn(async () => ({ id: 'new-doc' })),
  updateDoc: vi.fn(async () => undefined),
  setDoc: vi.fn(async () => undefined),
  writeBatch: vi.fn(() => ({
    update: vi.fn((target: { path: string }, data: Record<string, unknown>) => { batchWrites.push({ kind: 'update', path: target.path, data }); }),
    delete: vi.fn((target: { path: string }) => { batchWrites.push({ kind: 'delete', path: target.path }); }),
    set: vi.fn((target: { path: string }, data: Record<string, unknown>) => { batchWrites.push({ kind: 'set', path: target.path, data }); }),
    commit: vi.fn(async () => undefined),
  })),
  // A transaction's own trx.get() reads from the same seeded doc store getDoc() does — the real
  // SDK guarantees a transaction sees a consistent snapshot as of when it starts, which matters
  // for real concurrent-write races but not for what these tests check (single-shot correctness
  // of the FEFO/last-admin/phantom-stock logic against a fixed snapshot, not the retry-on-
  // conflict behavior itself — that needs a real emulator, not this mock). update()/set() calls
  // are recorded into lastTransactionWrites so a test can assert exactly what got written. The
  // whole transaction's reads/writes are queued (by running fn(trx) to completion) BEFORE the
  // path-prefix-rejection check below runs — mirrors the real SDK, which evaluates/commits every
  // queued read+write of one transaction together, not per individual trx.get()/update() call
  // (see commitReconcile's own "Bug fix (real incident, recurring...)" comment, AppContext.tsx,
  // for why that distinction matters to what this mock needs to simulate correctly).
  runTransaction: vi.fn(async (_db: unknown, fn: (trx: unknown) => unknown) => {
    const run = async (): Promise<unknown> => {
    const writes: TrxWrite[] = [];
    const reads: string[] = [];
    lastTransactionWrites = writes;
    lastTransactionReads = reads;
    allTransactionLogs.push({ reads, writes });
    const result = await fn({
      // The real SDK rejects a read issued after the transaction's first write (code 'invalid-argument') — enforced here so a read-after-write bug
      // (real incident: demoting / disabling another Admin always failed) cannot pass the tests while failing in production.
      get: vi.fn(async (target: { path: string }) => {
        if (writes.length > 0) throw Object.assign(new Error('Firestore transactions require all reads to be executed before all writes.'), { code: 'invalid-argument' });
        reads.push(target.path);
        return readSeededDoc(target.path);
      }),
      update: vi.fn((target: { path: string }, data: Record<string, unknown>) => { writes.push({ kind: 'update', path: target.path, data }); }),
      set: vi.fn((target: { path: string }, data: Record<string, unknown>) => { writes.push({ kind: 'set', path: target.path, data }); }),
    });
    if (failTransactionCommitForPathPrefix && writes.some((w) => w.path.startsWith(failTransactionCommitForPathPrefix!))) {
      if (--failTimes <= 0) failTransactionCommitForPathPrefix = null;
      throw Object.assign(new Error('simulated rules rejection (test double)'), { code: 'permission-denied' });
    }
    if (loseAnswer && writes.length) {
      loseAnswer = false;
      applyWrites(writes);
      return run();
    }
    if (keepWrites) applyWrites(writes);
    return result;
    };
    return run();
  }),
  increment: (n: number) => n,
  arrayUnion: (...v: unknown[]) => v,
  deleteField: () => undefined,
  serverTimestamp: () => new Date(),
  waitForPendingWrites: vi.fn(async () => undefined),
  disableNetwork: vi.fn(async () => undefined),
  enableNetwork: vi.fn(async () => undefined),
}));
