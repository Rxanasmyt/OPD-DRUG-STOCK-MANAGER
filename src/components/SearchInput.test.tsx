import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SearchInput } from './SearchInput';

function Box({ onPick }: { onPick: (q: string) => void }) {
  const [q, setQ] = useState('');
  return <><SearchInput value={q} onChange={setQ} placeholder="ค้น" onEnter={() => onPick(q)} /><button onClick={() => setQ('')}>picked</button><i data-testid="q">{q}</i></>;
}
describe('SearchInput', () => {
  it('passes typing on, and follows a value changed from outside', () => {
    render(<Box onPick={() => {}} />);
    const input = screen.getByPlaceholderText('ค้น') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'am' } }); fireEvent.change(input, { target: { value: 'amo' } });
    expect(screen.getByTestId('q').textContent).toBe('amo');
    fireEvent.click(screen.getByText('picked'));
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: 'amo' } });
    expect(input.value).toBe('amo');
    fireEvent.click(screen.getByLabelText('ล้างคำค้นหา'));
    expect(input.value).toBe('');
  });
  it('Enter sent together with the last letter picks from the full text, once', () => {
    const pick = vi.fn();
    render(<Box onPick={pick} />);
    const input = screen.getByPlaceholderText('ค้น');
    act(() => { fireEvent.change(input, { target: { value: 'MED-0035' } }); fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(pick.mock.calls).toEqual([['MED-0035']]);
  });
});
