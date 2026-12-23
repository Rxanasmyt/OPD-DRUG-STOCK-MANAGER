import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/** Live regression (3.381.0): the "camera cannot be opened" message covers the whole scanner, and with a z-index it sat above the ✕ button, the
 * "กรอกรหัสด้วยมือ" button and the manual-entry sheet. The screen looked normal but could not be closed or used. jsdom has no hit-testing, so the rule itself
 * is guarded here. */
describe('QR scanner without a camera', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  const rule = css.match(/^\.qr-error \{([^}]*)\}/m)?.[1] ?? '';

  it('the message never takes taps away from the buttons around it', () => {
    expect(rule).toContain('pointer-events: none');
    expect(rule).not.toContain('z-index');
  });

  it('hides the moving viewfinder and the "get closer" hint while the camera is unavailable', () => {
    expect(css).toMatch(/\.qr-modal:has\(\.qr-error\) \.qr-live \{ display: none; \}/);
    const modal = readFileSync('src/components/QrModal.tsx', 'utf8');
    expect(modal).toContain('className="qr-modal"');
    expect(modal.match(/className="qr-live"/g)).toHaveLength(2);
  });
});
