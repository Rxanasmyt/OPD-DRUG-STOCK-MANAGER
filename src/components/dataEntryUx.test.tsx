// Data-entry speed: tapping a quantity field that already holds a number selects it (typing replaces, no delete first);
// the drug search box switches off phone autocorrect/capitalisation/spellcheck that mangle drug names.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { NumberStepper } from './NumberStepper';
import { SearchInput } from './SearchInput';

function Harness() { const [v, setV] = useState('10'); return <NumberStepper value={v} onChange={setV} unit="เม็ด" />; }

describe('NumberStepper — fast entry', () => {
  it('replaces the existing number when you tap the field and type', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const f = screen.getByRole('textbox', { name: 'จำนวน (เม็ด)' }) as HTMLInputElement;
    await user.click(f);
    await waitFor(() => expect(f.selectionStart === 0 && f.selectionEnd === 2).toBe(true));
    await user.keyboard('5');
    expect(f.value).toBe('5');
  });
  it('asks the keyboard for a numeric pad with a "done" key and no autofill history', () => {
    render(<Harness />);
    const f = screen.getByRole('textbox', { name: 'จำนวน (เม็ด)' });
    expect(f).toHaveAttribute('inputmode', 'numeric');
    expect(f).toHaveAttribute('enterkeyhint', 'done');
    expect(f).toHaveAttribute('autocomplete', 'off');
  });
});

describe('SearchInput — drug-name typing', () => {
  it('turns off autocorrect, auto-capitalise and spellcheck, and shows a search key', () => {
    render(<SearchInput value="" onChange={() => {}} placeholder="ค้นหาชื่อยา" />);
    const f = screen.getByPlaceholderText('ค้นหาชื่อยา');
    expect(f).toHaveAttribute('autocorrect', 'off');
    expect(f).toHaveAttribute('autocapitalize', 'off');
    expect(f).toHaveAttribute('spellcheck', 'false');
    expect(f).toHaveAttribute('enterkeyhint', 'search');
    expect(f).toHaveAttribute('autocomplete', 'off');
  });
});

describe('NumberStepper — keyboard finish', () => {
  it('Enter calls onEnter (and focuses on mount with autoFocus)', async () => {
    const user = userEvent.setup();
    let hits = 0;
    render(<NumberStepper value="5" onChange={() => {}} unit="เม็ด" autoFocus onEnter={() => { hits++; }} />);
    const f = screen.getByRole('textbox', { name: 'จำนวน (เม็ด)' });
    expect(document.activeElement).toBe(f);
    await user.keyboard('{Enter}');
    expect(hits).toBe(1);
  });
});
