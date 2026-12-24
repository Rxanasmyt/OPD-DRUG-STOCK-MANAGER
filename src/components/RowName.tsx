import type { ReactNode } from 'react';

/** The drug name inside a tappable row, as the row's one real button. The whole row still opens on a tap (its own onClick); it is no longer a
 *  role="button" itself, because a row that is a button and also holds buttons and number boxes (1) reads as one jumbled button to a screen reader and
 *  (2) used to take Enter/Space from everything inside it: Enter in the quantity box on เติมหน้างาน threw people onto the stock card mid-refill. */
export function RowName({ onOpen, title, className = '', children }: { onOpen: () => void; title?: string | undefined; className?: string; children: ReactNode }) {
  return <button type="button" className={'row-open ' + className} title={title} onClick={(e) => { e.stopPropagation(); onOpen(); }}>{children}</button>;
}
