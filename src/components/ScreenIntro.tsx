// A screen's "what is this page for" text, as a compact card: an icon + one-line headline always visible, the full explanation
// one tap away. Several screens opened with a 4–6 line grey paragraph that pushed the real controls half a screen down — read
// once, then skipped every day after. Same content, still in the page (and in the DOM for search/screen readers).
import { Glyph } from './Glyph';
import type { ReactNode } from 'react';

export function ScreenIntro({ icon, title, children, testId }: { icon: string; title: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <details className="screen-intro" data-testid={testId ?? 'screen-intro'}>
      <summary>
        <span className="screen-intro-ico" aria-hidden="true"><Glyph e={icon} size={19} /></span>
        <span className="screen-intro-title">{title}</span>
        <span className="screen-intro-more">อ่านเพิ่ม</span>
      </summary>
      <div className="screen-intro-body">{children}</div>
    </details>
  );
}
