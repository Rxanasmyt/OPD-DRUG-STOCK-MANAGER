// After a minute without a touch the live lists rest (free daily quota) and the numbers stand still. Nothing on the screen said so.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SyncPaused from './SyncPaused';

describe('SyncPaused', () => {
  it('says as of when the numbers are, only while they rest, and starts afresh each time', () => {
    const { rerender } = render(<SyncPaused paused={false} />);
    expect(screen.queryByTestId('sync-paused')).toBeNull();
    rerender(<SyncPaused paused />);
    const first = screen.getByTestId('sync-paused').textContent;
    expect(first).toMatch(/^ตัวเลข ณ \d{2}:\d{2} น\. · แตะจอเพื่ออัปเดต$/);
    rerender(<SyncPaused paused />);
    expect(screen.getByTestId('sync-paused').textContent).toBe(first);
    rerender(<SyncPaused paused={false} />);
    expect(screen.queryByTestId('sync-paused')).toBeNull();
  });
});
