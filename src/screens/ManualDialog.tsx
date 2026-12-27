import { lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';

interface Props { onClose: () => void; initialId?: string | undefined }

const Cover = ({ onClose, text }: { onClose: () => void; text: string }) => createPortal(
  <div className="um-overlay um-wait" role="dialog" aria-modal="true" aria-label="คู่มือการใช้งานแอป"><p role="status">{text}</p><button type="button" className="btn-outline" onClick={onClose}>ปิด</button></div>, document.body);
const Failed = ({ onClose }: Props) => <Cover onClose={onClose} text="เปิดคู่มือไม่ได้ เพราะเน็ตช้าหรือหลุด — ปิดแล้วโหลดแอปใหม่อีกครั้ง" />;
// The manual is a large part of the app's own code and changes with nearly every version, but few open it on a given day: it is fetched when it is opened
// (the installed app already has it on the device), not with the first screen.
const Full = lazy(() => import('./UserManual').catch(() => ({ default: Failed })));

export default function ManualDialog(props: Props) {
  return <Suspense fallback={<Cover onClose={props.onClose} text="กำลังเปิดคู่มือ…" />}><Full {...props} /></Suspense>;
}
