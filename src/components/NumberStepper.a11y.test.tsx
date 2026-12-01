// Accessibility regression (WCAG 4.1.2 name/role/value): the quantity field flanked by − / + had no accessible name — a screen reader announced it
// only as "edit text", while its two buttons were labelled. It is used by transfer-scan, receive, ward-move and adjust/return.
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { NumberStepper } from './NumberStepper';

describe('NumberStepper — accessible name', () => {
  it('names the quantity field with its unit', () => {
    render(<NumberStepper value="5" onChange={() => {}} unit="เม็ด" />);
    expect(screen.getByRole('textbox', { name: 'จำนวน (เม็ด)' })).toBeInTheDocument();
  });
  it('still has a name without a unit', () => {
    render(<NumberStepper value="5" onChange={() => {}} />);
    expect(screen.getByRole('textbox', { name: 'จำนวน' })).toBeInTheDocument();
  });
});
