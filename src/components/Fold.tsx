import type { ReactNode } from 'react';

/** A section that is only opened now and then: its name and, on the same line, what it is set to right now. */
export function Fold({ title, value, children, open, testid }: { title: ReactNode; value?: ReactNode; children: ReactNode; open?: boolean; testid?: string }) {
  return (
    <details className="card fold" open={open} data-testid={testid}>
      <summary><b>{title}</b>{value != null && value !== '' && <span>{value}</span>}</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
