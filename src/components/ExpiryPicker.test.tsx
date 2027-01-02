import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ExpiryPicker } from './ExpiryPicker';

function Box() { const [v, setV] = useState(''); return <><ExpiryPicker value={v} onChange={setV} /><output data-testid="v">{v}</output></>; }

describe('ExpiryPicker', () => {
  it('says what is missing while only half is chosen, and nothing once it is a date', () => {
    render(<Box />);
    expect(screen.queryByText(/ไม่อย่างนั้นจะไม่บันทึก/)).toBeNull();
    fireEvent.change(screen.getByLabelText('เดือนหมดอายุ'), { target: { value: '2' } });
    expect(screen.getByText(/เลือกปีด้วย/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('ปีหมดอายุ'), { target: { value: '2028' } });
    expect(screen.queryByText(/ไม่อย่างนั้นจะไม่บันทึก/)).toBeNull();
    expect(screen.getByTestId('v').textContent).toBe('2028-02-29');
  });
});
