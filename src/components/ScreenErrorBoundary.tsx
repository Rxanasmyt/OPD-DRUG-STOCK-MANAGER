// Per-screen error boundary. The root ErrorBoundary (main.tsx) replaced the WHOLE app — header and bottom nav included — with
// "เกิดข้อผิดพลาด" whenever any one screen threw during render (e.g. one malformed doc reaching a report), leaving reload as the
// only way out. This one sits inside <main>, so a broken screen shows an inline card while the header, the bottom nav and every
// other screen keep working. It is remounted on every navigation (App.tsx keys its wrapper by screen), so leaving the screen
// clears the error. A stale-deploy chunk error is passed up to the root boundary, which reloads once.
import { Glyph } from './Glyph';
import { Component, type ReactNode } from 'react';
import { reportError } from '../monitoring';

const CHUNK_ERROR_RE = /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch/i;

type Props = { children: ReactNode; screen: string; onHome: () => void };
type State = { error: Error | null; tries: number };

export class ScreenErrorBoundary extends Component<Props, State> {
  state: State = { error: null, tries: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error('Screen render error (' + this.props.screen + '):', error, info.componentStack);
    if (!CHUNK_ERROR_RE.test(error.message)) reportError(error, { componentStack: info.componentStack, screen: this.props.screen });
  }

  render() {
    const { error, tries } = this.state;
    if (!error) return this.props.children;
    // a new app version was deployed under this tab: let the root boundary do its one-time reload
    if (CHUNK_ERROR_RE.test(error.message)) throw error;
    return (
      <div role="alert" data-testid="screen-error" style={{ margin: '24px 16px', padding: '22px 18px', borderRadius: 18, textAlign: 'center', background: 'var(--bg-card)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }}>
        <div className="empty-ico empty-ico--warn" aria-hidden="true"><Glyph e="⚠️" size={30} /></div>
        <div style={{ fontSize: 15.5, fontWeight: 800, marginBottom: 6 }}>หน้านี้แสดงผลไม่ได้</div>
        <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 16 }}>
          ข้อมูลสต็อกยังปลอดภัย ไม่ถูกกระทบ — ใช้เมนูด้านล่างไปหน้าอื่นได้ตามปกติ ถ้าเปิดหน้านี้แล้วเป็นซ้ำ ให้แจ้งผู้ดูแลระบบ
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {tries < 2 && (
            <button type="button" className="btn-primary" onClick={() => this.setState({ error: null, tries: tries + 1 })} style={{ minHeight: 46, padding: '10px 18px', borderRadius: 12, fontWeight: 700 }}>ลองอีกครั้ง</button>
          )}
          <button type="button" className="btn-outline" onClick={() => { this.setState({ error: null, tries: 0 }); this.props.onHome(); }} style={{ minHeight: 46, padding: '10px 18px', borderRadius: 12, fontWeight: 700 }}>กลับหน้าหลัก</button>
        </div>
      </div>
    );
  }
}
