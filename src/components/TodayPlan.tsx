import type { ReactNode } from 'react';
import { Glyph } from './Glyph';
import { nf } from '../utils/format';

export interface PlanStep { id: string; icon: string; title: string; /** the number that matters, or null for a yes/no job */ left: number | null; unit?: string; note: ReactNode; done: boolean; progress?: number; /** late, not merely next */ late?: boolean; /** not due today: when it is, in place of a number */ later?: string | undefined; cta: string; onGo: () => void }

/** "แผนวันนี้": the day's work in the order that makes each next step right, with no drug counted twice. Live finding (24 Dec 2026): Home listed 139 drugs to
 * refill, but 83 of those had a shelf number already proved wrong (count first) and 55 had nothing in substock — 30 could really be refilled.
 * One job at a time: the next one carries the only filled button on the page, finished ones shrink to a line. */
export function TodayPlan({ steps }: { steps: PlanStep[] }) {
  const today = steps.filter((s) => !s.later || s.done), next = today.find((s) => !s.done);
  const doneN = today.filter((s) => s.done).length;
  return (
    <section className="card plan" data-testid="today-plan" aria-label="แผนวันนี้">
      <div className="plan-head">
        <b>แผนวันนี้</b>
        <span>{doneN === today.length ? 'ครบทุกข้อแล้ว' : 'เสร็จ ' + doneN + ' จาก ' + today.length + ' ข้อ'}</span>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} data-done={s.done ? '1' : undefined} data-next={s === next ? '1' : undefined} data-late={s.late && !s.done ? '1' : undefined} style={{ ['--i' as string]: i }}>
            <button type="button" onClick={s.onGo} data-testid={'plan-' + s.id}>
              <span className="plan-dot" aria-hidden="true">{s.done ? <Glyph e="ok" size={22} /> : <Glyph e={s.icon} size={20} />}</span>
              <span className="plan-txt">
                <b>{s.title.split('เมื่อวาน').flatMap((t, k) => (k ? [<span key={k} className="nb">เมื่อวาน</span>, t] : [t]))}</b>
                <small>{s.note}</small>
                {s.progress != null && !s.done && <span className="plan-bar" aria-hidden="true"><i style={{ width: Math.round(Math.min(1, s.progress) * 100) + '%' }} /></span>}
              </span>
              {s === next
                ? <span className="plan-go">{s.cta}{s.left != null && <> <b>{nf(s.left)}</b> {s.unit ?? 'ตัว'}</>}</span>
                : <span className="plan-n">{s.done ? 'เสร็จแล้ว' : s.later ?? (s.left != null ? <><b>{nf(s.left)}</b> {s.unit ?? 'ตัว'}</> : s.cta)}</span>}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
