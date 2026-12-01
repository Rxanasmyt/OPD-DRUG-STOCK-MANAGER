// Shared by the in-app "send to LINE" buttons: each admin/pharmacist pastes their OWN fine-grained GitHub token (Actions: Read and write,
// this repo only). It lives only in this browser (localStorage) and is sent only to api.github.com, to ask GitHub to run one workflow.
// The MOPH Notify keys never enter the app — they stay in GitHub secrets and are used by the workflow's script.
const REPO = 'Rxanasmyt/OPD-DRUG-STOCK-MANAGER';
export const TOKEN_KEY = 'opd-gh-dispatch-token';
export const TOKEN_RE = /^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/;

export const workflowPageUrl = (file: string) => `https://github.com/${REPO}/actions/workflows/${file}`;
export const dispatchUrl = (file: string) => `https://api.github.com/repos/${REPO}/actions/workflows/${file}/dispatches`;

export function readToken(): string { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } }
/** false = rejected (malformed or the browser refuses storage) */
export function saveToken(raw: string): 'ok' | 'invalid' | 'blocked' {
  const t = raw.trim();
  if (!TOKEN_RE.test(t)) return 'invalid';
  try { localStorage.setItem(TOKEN_KEY, t); return 'ok'; } catch { return 'blocked'; }
}
export function clearToken(): void { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }

/** Why a dispatch failed, in plain Thai (never includes the token). */
export function dispatchErrorText(status: number): string {
  if (status === 401) return 'token ไม่ถูกต้องหรือหมดอายุ — สร้าง token ใหม่แล้ววางอีกครั้ง';
  if (status === 403 || status === 404) return 'token ไม่มีสิทธิ์สั่งงานโปรเจกต์นี้ (ต้องเลือก repo OPD-DRUG-STOCK-MANAGER และสิทธิ์ Actions: Read and write)';
  if (status === 422) return 'GitHub ไม่รับค่าที่ส่ง (เวอร์ชันเก่า/ค่าไม่ถูกต้อง) — ลองใช้ปุ่มเปิดหน้า GitHub แทน';
  return 'ส่งคำสั่งไม่สำเร็จ (รหัส ' + status + ')';
}

/** Ask GitHub to run `file` on main with `inputs`. Returns the HTTP status (204 = started); throws only on network failure. */
export async function dispatchWorkflow(file: string, inputs: Record<string, string>, token: string): Promise<number> {
  const res = await fetch(dispatchUrl(file), {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs }),
  });
  return res.status;
}
