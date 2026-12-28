import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../src/store/AppContext';
import { LESSONS, type Lesson } from './lessons';
import { ROLES } from './data';
import { look, practiceSince, signInAs, startAgain, watch } from './store';
import { practiceFile, saveFile } from './file';

const NOW_KEY = 'practice-lesson';
const readNow = () => { try { return localStorage.getItem(NOW_KEY); } catch { return null; } };
const doneNow = () => new Set(LESSONS.filter((l) => l.done(look, practiceSince())).map((l) => l.id));

/** The strip above the app, the list of exercises, and the welcome page. It stands beside <body>, so that nothing the app opens can cover it. */
export function Practice() {
  const { state, go, setRecvTab, attachFiles } = useApp();
  const [host] = useState(() => Object.assign(document.createElement('div'), { id: 'practice' }));
  const [done, setDone] = useState(doneNow);
  const [now, setNow] = useState<string | null>(readNow);
  const [open, setOpen] = useState(false), [seeLogin, setSeeLogin] = useState(false), [ask, setAsk] = useState(false), [well, setWell] = useState<Lesson | null>(null);
  const strip = useRef<HTMLDivElement>(null), before = useRef(done);
  const inApp = state.authStatus === 'signedIn', welcome = state.authStatus === 'signedOut' && !seeLogin;

  useEffect(() => { document.documentElement.appendChild(host); return () => host.remove(); }, [host]);
  // The app starts right under the strip, however many lines the strip takes on this screen.
  useEffect(() => {
    const el = strip.current; if (!el) return;
    const fit = () => { const r = document.documentElement.style, h = el.offsetHeight; r.setProperty('--strip', h + 'px'); r.setProperty('--app-h', window.innerHeight - h + 'px'); };
    fit(); const eye = new ResizeObserver(fit); eye.observe(el); window.addEventListener('resize', fit);
    return () => { eye.disconnect(); window.removeEventListener('resize', fit); };
  }, []);
  useEffect(() => { let t = 0; const off = watch(() => { window.clearTimeout(t); t = window.setTimeout(() => setDone(doneNow()), 250); }); return () => { window.clearTimeout(t); off(); }; }, []);
  useEffect(() => { const fresh = LESSONS.find((l) => done.has(l.id) && !before.current.has(l.id)); before.current = done; if (fresh) setWell(fresh); }, [done]);
  useEffect(() => { if (inApp) setSeeLogin(false); }, [inApp]);
  useEffect(() => { if (!open) return; const shut = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; window.addEventListener('keydown', shut); return () => window.removeEventListener('keydown', shut); }, [open]);
  const choose = useCallback((id: string | null) => { setNow(id); setWell(null); try { if (id) localStorage.setItem(NOW_KEY, id); else localStorage.removeItem(NOW_KEY); } catch { /* blocked */ } }, []);

  const lesson = LESSONS.find((l) => l.id === now) ?? null, next = useMemo(() => LESSONS.find((l) => !done.has(l.id)) ?? null, [done]);
  const visit = (l: Lesson) => { choose(l.id); setOpen(false); if (l.tab) setRecvTab(l.tab); go(l.screen); };
  const attach = async (l: Lesson) => { const f = await practiceFile(l.file!); choose(l.id); setOpen(false); await attachFiles([f]); };
  const keep = async (l: Lesson) => { const f = await practiceFile(l.file!); choose(l.id); saveFile(f); };

  return createPortal(
    <>
      <div className="pr-strip" ref={strip} data-testid="practice-strip">
        <div className="pr-top">
          <span className="pr-sign"><b>โหมดฝึก</b><span> ข้อมูลสมมติ ไม่กระทบของจริง</span></span>
          {inApp && <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>บทฝึก {done.size}/{LESSONS.length}</button>}
          {!inApp && !welcome && <button type="button" onClick={() => { setSeeLogin(false); signInAs(null); }}>เลือกบทบาทฝึก</button>}
        </div>
        {inApp && !open && (well ? (
          <div className="pr-now ok" role="status"><span>✓ ทำได้แล้ว: {well.title}</span>
            {next ? <button type="button" onClick={() => { choose(next.id); setOpen(true); }}>บทต่อไป</button> : <button type="button" onClick={() => setWell(null)}>ครบทุกบทแล้ว</button>}</div>
        ) : lesson && !done.has(lesson.id) ? (
          <div className="pr-now"><span>กำลังฝึก: {lesson.title}</span><button type="button" onClick={() => setOpen(true)}>ดูขั้นตอน</button></div>
        ) : null)}
      </div>
      {inApp && open && (
        <div className="pr-back" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <section className="pr-list" role="dialog" aria-label="บทฝึก">
            <header><h2>บทฝึก</h2><button type="button" onClick={() => setOpen(false)}>ปิด</button></header>
            <p>ทำตามลำดับหรือเลือกเฉพาะเรื่องก็ได้ ทำสำเร็จแล้วแอปติ๊กให้เอง</p>
            <ol>
              {LESSONS.map((l) => (
                <li key={l.id} className={done.has(l.id) ? 'did' : ''}>
                  <button type="button" className="pr-title" aria-expanded={now === l.id} onClick={() => choose(now === l.id ? null : l.id)}>
                    <i aria-hidden="true">{done.has(l.id) ? '✓' : ''}</i><span><b>{l.title}</b><small>{l.when}{done.has(l.id) ? ' · ทำแล้ว' : ''}</small></span></button>
                  {now === l.id && (
                    <div className="pr-steps">
                      <ol>{l.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                      <div className="pr-acts">
                        {l.file && <button type="button" className="main" onClick={() => void attach(l)}>แนบไฟล์ตัวอย่างให้เลย</button>}
                        {l.file && <button type="button" onClick={() => void keep(l)}>บันทึกไฟล์ตัวอย่าง</button>}
                        <button type="button" className={l.file ? '' : 'main'} onClick={() => visit(l)}>ไปหน้านี้</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            <footer>
              <h3>เปลี่ยนบทบาท</h3>
              <div className="pr-acts">{ROLES.map((r) => <button key={r.uid} type="button" disabled={state.myUid === r.uid} onClick={() => { setOpen(false); signInAs(r.uid); }}>{r.label}</button>)}</div>
              <h3>เริ่มข้อมูลใหม่</h3>
              {ask ? <div className="pr-acts"><button type="button" className="stop" onClick={startAgain}>ลบที่ฝึกไว้ แล้วเริ่มใหม่</button><button type="button" onClick={() => setAsk(false)}>ไม่ลบ</button></div>
                : <div className="pr-acts"><button type="button" onClick={() => setAsk(true)}>เริ่มใหม่ตั้งแต่ต้น</button></div>}
              <p>ที่ฝึกไว้อยู่ในเครื่องนี้เท่านั้น คนอื่นไม่เห็น และเริ่มชุดใหม่ให้เองทุกวัน</p>
            </footer>
          </section>
        </div>
      )}
      {welcome && (
        <main className="pr-hello">
          <div>
            <h1>ฝึกใช้งานแอปห้องยา</h1>
            <p>หน้าจอและปุ่มเหมือนแอปจริงทุกอย่าง แต่ยา ตัวเลข และชื่อคนเป็นข้อมูลสมมติ ลองกดได้เต็มที่ ไม่มีอะไรไปถึงข้อมูลจริงของโรงพยาบาล</p>
            <h2>เริ่มฝึกในบทบาท</h2>
            {ROLES.map((r) => <button key={r.uid} type="button" onClick={() => { signInAs(r.uid); if (!done.size) { choose(LESSONS[0]!.id); setOpen(true); } }}>{r.label}</button>)}
            <p className="pr-small">ไม่ต้องใช้รหัสผ่านจริง และอย่าใส่ชื่อหรือ HN ของผู้ป่วยจริงในหน้านี้</p>
            <button type="button" className="pr-link" onClick={() => setSeeLogin(true)}>ดูหน้าเข้าสู่ระบบ หรือลองสมัครบัญชี</button>
          </div>
        </main>
      )}
    </>, host);
}
