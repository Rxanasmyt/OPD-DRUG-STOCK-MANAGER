import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { MedNameBar, splitMedName } from './MedNameBar';

describe('splitMedName', () => {
  it('puts everything from the first digit into the dose pill', () => {
    expect(splitMedName('METFORMIN - PL 500 mg. เม็ด')).toEqual({ primary: 'METFORMIN - PL', dose: '500 mg. เม็ด' });
  });
  it('keeps a name with no digits whole', () => {
    expect(splitMedName('ยา ครึ่งชั้น')).toEqual({ primary: 'ยา ครึ่งชั้น', dose: '' });
  });
  it('keeps a strength-first name whole instead of showing an empty bar', () => {
    expect(splitMedName('10 mg. AMLODIPINE')).toEqual({ primary: '10 mg. AMLODIPINE', dose: '' });
  });
});

describe('MedNameBar', () => {
  it('shows name and strength as separate pieces but exposes the full name once to assistive tech and text search', () => {
    const { container } = render(<MedNameBar name="AMLODIPINE 10 mg เม็ด" code="C4-6" variant="sheet" />);
    expect(screen.getAllByText('AMLODIPINE 10 mg เม็ด')).toHaveLength(1);
    expect(container.querySelector('.mn-name')!.textContent).toBe('AMLODIPINE');
    expect(container.querySelector('.mn-dose')!.textContent).toBe('10 mg เม็ด');
    expect(container.querySelector('.mn-name')!.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.mn-bar')!.getAttribute('data-variant')).toBe('sheet');
  });
  it('renders a dose-less name once, not twice', () => {
    render(<MedNameBar name="ยา ครึ่งชั้น" code="X1" />);
    expect(screen.getAllByText('ยา ครึ่งชั้น')).toHaveLength(1);
  });
});

describe('MedNameBar styling contract', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  it('wraps (a long name must drop to a new line, never run under the controls beside it) and can shrink', () => {
    const rule = /\.mn-bar \{([^}]*)\}/.exec(css)![1]!;
    expect(rule).toContain('display: flex');
    expect(rule).toContain('flex-wrap: wrap');
    expect(rule).toContain('min-width: 0');
  });
});
