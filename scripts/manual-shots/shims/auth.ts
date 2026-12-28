// Fake firebase/auth for the screenshot build and the practice site: the accounts are the `usernames` documents of the store in this page, and any password will do.
// The driver script of the screenshots calls window.__demo.fireAuth(); the practice site sets __demo.me first (who was signed in before a reload, or null).
type Me = { uid: string } | null;
type Cb = (u: Me) => void;
interface Demo { me?: Me; fireAuth: Cb; hasAuthListener: () => boolean; onAuth?: Cb; dump: (path: string) => { id: string; uid?: string }[]; seedDoc: (path: string, data: unknown) => void }
const w = window as unknown as { __demo: Demo };
const d = (w.__demo = w.__demo || ({} as Demo));
const cbs = new Set<Cb>();
export const auth: { currentUser: Me } = { currentUser: { uid: 'demo' } };
d.fireAuth = (u) => { auth.currentUser = u; d.me = u; d.onAuth?.(u); for (const cb of [...cbs]) cb(u); };
d.hasAuthListener = () => cbs.size > 0;
const no = (code: string) => Object.assign(new Error(code), { code });
const nameOf = (email: string) => email.split('@')[0] ?? '';
const user = (uid: string) => ({ user: { uid, delete: async () => undefined } });

export const onAuthStateChanged = (_a: unknown, cb: Cb) => {
  cbs.add(cb);
  if (d.me !== undefined) { auth.currentUser = d.me; setTimeout(() => { if (cbs.has(cb)) cb(d.me ?? null); }, 0); }
  return () => { cbs.delete(cb); };
};
export const signInWithEmailAndPassword = async (_a: unknown, email: string) => {
  const uid = d.dump('usernames').find((x) => x.id === nameOf(email))?.uid;
  if (!uid) throw no('auth/invalid-credential');
  setTimeout(() => d.fireAuth({ uid }), 0);
  return user(uid);
};
export const createUserWithEmailAndPassword = async (_a: unknown, email: string) => {
  const uid = 'new-' + nameOf(email);
  setTimeout(() => d.fireAuth({ uid }), 0);
  return user(uid);
};
export const signOut = async () => { d.fireAuth(null); };
export const updatePassword = async () => undefined;
export const setPersistence = async () => undefined;
export const browserLocalPersistence = {};
export const browserSessionPersistence = {};
export const getAuth = () => auth;
