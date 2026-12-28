// Stand-in for src/firebase.ts in the screenshot build and the practice site: no network, no real project.
export const app = {};
export { auth } from './auth';
export const db = {};
export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase();
export const usernameToEmail = (u: string) => `${u.trim().toLowerCase()}@demo.local`;
