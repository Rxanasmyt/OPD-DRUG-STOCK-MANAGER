// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MedText, SameNameCtx, SameNameStrip } from './SameName';
import { MedNameBar } from './MedNameBar';
import { sameNames } from '../utils/sameName';
import type { Med } from '../types';

const m = (id: string, name: string, unit = 'เม็ด') => ({ id, code: 'C-' + id, name, unit, active: true, bin: 'A' + id, binSub: 'S' + id, shared: true }) as unknown as Med;
const tab = m('1', 'DEMOSEMIDE 40 mg. เม็ด'), inj = m('2', 'DEMOSEMIDE inj. 20 mg/2ml', 'Amp'), own = m('3', 'OTHERIDE 5 mg เม็ด');
const show = (ui: React.ReactNode) => render(<SameNameCtx.Provider value={sameNames([tab, inj, own])}>{ui}</SameNameCtx.Provider>);
afterEach(cleanup);

describe('marks for drugs that share a name', () => {
  it('shows strength and form in words; a drug with a name of its own stays plain', () => {
    const { container } = show(<><p data-testid="a"><MedText m={inj} /></p><p data-testid="b"><MedText m={own} /></p></>);
    expect(screen.getByTestId('a').querySelector('.sn-form')!.textContent).toBe('ยาฉีด');
    expect(screen.getByTestId('a').querySelector('.sn-dose')!.textContent).toBe('20 mg/2ml');
    expect(screen.getByTestId('b').innerHTML).toBe(own.name);
    expect(container.querySelector('.mn-sr')!.textContent).toBe(inj.name); // read aloud once, in full
  });

  it('marks the name bar by the drug\'s code', () => {
    const { container } = show(<><MedNameBar name={tab.name} code={tab.code} /><MedNameBar name={own.name} code={own.code} /></>);
    expect([...container.querySelectorAll('.sn-form')].map((x) => x.textContent)).toEqual(['เม็ด']);
  });

  it('lists the others beside the amount and changes over when one is pressed', () => {
    const pick = vi.fn(); show(<SameNameStrip med={tab} onPick={pick} place="sub" />);
    expect(screen.getByTestId('same-name').textContent).toContain('2 แบบ');
    const other = screen.getByRole('button', { name: 'เปลี่ยนเป็น ' + inj.name });
    expect(other.textContent).toContain('ชั้น S2');
    fireEvent.click(other); expect(pick).toHaveBeenCalledWith('2');
    cleanup(); show(<SameNameStrip med={own} onPick={pick} />); expect(screen.queryByTestId('same-name')).toBeNull();
  });
});
