// Reads a plain confirm message (written as text all over the app) into what the dialog shows: how serious it is, a headline, and the rest.
export type DialogTone = 'stop' | 'warn' | 'ask';
export interface DialogText { tone: DialogTone; title: string; body: { kind: 'text' | 'bullet'; text: string }[] }

const LEAD_MARK = /^(?:⛔|⚠️?|🔁|❓)\s*/u;

export function readDialogText(message: string): DialogText {
  const lines = message.split('\n').map((l) => l.trim());
  while (lines.length && !lines[0]) lines.shift();
  const first = lines.shift() ?? '';
  // "ถาวร" / "กู้คืนไม่ได้": nothing brings it back. ⛔ is entryGuard's "very likely a mistake".
  const tone: DialogTone = /^⛔/u.test(first) || /ถาวร|กู้คืนไม่ได้|ย้อนกลับไม่ได้/.test(message) ? 'stop' : /⚠|🔁|⛔/u.test(message) ? 'warn' : 'ask';
  // one long line "ล้างทั้งหมด? จำนวนที่ใส่ไว้จะหายไป" → the question is the headline, the consequence goes under it
  let headline = first.replace(LEAD_MARK, '');
  const q = headline.indexOf('? ');
  if (!lines.some(Boolean) && q > 0 && q < 90) { lines.push(headline.slice(q + 2)); headline = headline.slice(0, q + 1); }
  const body: DialogText['body'] = [];
  for (const l of lines) {
    if (!l) continue;
    body.push(l.startsWith('•') ? { kind: 'bullet', text: l.replace(/^•\s*/, '') } : { kind: 'text', text: l });
  }
  return { tone, title: headline, body };
}
