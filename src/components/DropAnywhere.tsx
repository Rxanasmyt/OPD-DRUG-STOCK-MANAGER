import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store/AppContext';
import { Glyph } from './Glyph';
import { takeSharedFiles } from '../utils/sharedFiles';

const hasFiles = (d: DataTransfer | null): boolean => !!d && [...d.types].includes('Files');

/** A file let go anywhere in the window, pasted, or shared to the app from the phone, ends up on the screen it belongs to. Without this a file dropped beside
 * the box was opened by the browser IN PLACE of the app, with whatever had been typed. */
export function DropAnywhere() {
  const { state, attachFiles } = useApp();
  const [over, setOver] = useState(false);
  const ready = state.authStatus === 'signedIn' && state.dbReady;
  const ref = useRef({ ready, attachFiles }); ref.current = { ready, attachFiles };
  useEffect(() => {
    let depth = 0;
    const end = () => { depth = 0; setOver(false); };
    const enter = (e: DragEvent) => { if (hasFiles(e.dataTransfer)) { depth++; if (ref.current.ready) setOver(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e.dataTransfer) && --depth <= 0) end(); };
    const move = (e: DragEvent) => { if (hasFiles(e.dataTransfer)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = ref.current.ready ? 'copy' : 'none'; } };
    const drop = (e: DragEvent) => { if (!hasFiles(e.dataTransfer)) return; e.preventDefault(); if (ref.current.ready) void ref.current.attachFiles([...(e.dataTransfer?.files ?? [])]); };
    // cells copied from Excel come with a picture of themselves; text on the clipboard means it is the text that is being pasted
    const paste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])]; if (!f.length || !ref.current.ready || e.clipboardData?.types.includes('text/plain')) return; e.preventDefault(); void ref.current.attachFiles(f); };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave); window.addEventListener('dragover', move); window.addEventListener('drop', drop); window.addEventListener('paste', paste);
    window.addEventListener('drop', end, true); // also when a box on the screen took the file itself
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', move); window.removeEventListener('drop', drop); window.removeEventListener('paste', paste); window.removeEventListener('drop', end, true); };
  }, []);
  useEffect(() => { if (ready) void takeSharedFiles().then((f) => { if (f.length) void ref.current.attachFiles(f); }); }, [ready]);
  if (state.attachBusy === 'sort') return <div className="da-look" role="status"><i aria-hidden="true" /> กำลังดูว่าเป็นไฟล์อะไร…</div>;
  return over ? <div className="da" aria-hidden="true"><div><Glyph e="📎" size={34} /><b>วางตรงไหนก็ได้</b><span>แอปดูเองว่าเป็นไฟล์ HOSxP หรือใบเบิกจากคลัง แล้วพาไปหน้าที่ถูก</span></div></div> : null;
}
