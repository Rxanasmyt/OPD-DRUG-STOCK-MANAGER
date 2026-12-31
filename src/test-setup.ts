// Global vitest setup — loaded once via vite.config.ts's test.setupFiles. Adds jest-dom's
// DOM-specific matchers (toBeInTheDocument, toBeDisabled, etc.) to every test file's `expect`
// without each one having to import it individually.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// A screen loaded on demand can take over a second to arrive while three test runs share the machine; the default limit of 1 s then failed whichever test came first.
configure({ asyncUtilTimeout: 4000 });

// Registers the firebase/auth + firebase/firestore + ../firebase mocks for the whole test
// run — see firebaseTestDouble.ts's own doc comment for why this is not optional: without it,
// any test that imports AppContext.tsx (directly or via a screen) would try to talk to the
// real production Firestore project.
import { resetFirebaseTestDouble } from './test-utils/firebaseTestDouble';

// jsdom has no ResizeObserver implementation at all — real browsers do, so this only ever
// surfaces here. LabelsScreen's AutoFitText/AutoFitTitle (font-size-to-fit-box measurement)
// construct one on mount, which throws "ResizeObserver is not defined" and crashes any test
// that renders that screen without this stub. A no-op is fine: these tests never resize the
// jsdom viewport mid-test, so the fit-callback firing once on mount (main.tsx's real code
// still reads clientWidth itself) is all any test here needs.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;

// @testing-library/react's auto-cleanup-after-each-test only self-registers when it detects a
// Jest-style global `afterEach` — this project's vitest config doesn't set `globals: true`
// (each test file explicitly imports describe/it/expect instead), so that auto-registration
// never fires and every test's rendered tree was piling up in the same jsdom document as the
// next test's. Wiring both cleanups explicitly here, once, covers every test file.
// Live finding (Dec 2026): two neighbours with the same key for a single render left the first one in the page for good — in the counting walk the cards of the
// drugs already counted piled up above the next one, and every text-based test still passed. React only warns, so any such warning (and the other ones that mean
// a page is not what the code says) fails the test it happens in.
const PAGE_IS_WRONG = /two children with the same key|unique "key" prop|Cannot update a component|a style property during rerender|Maximum update depth|cannot appear as a descendant|cannot be a descendant|cannot contain a nested/;
const said: string[] = [];
const consoleError = console.error;
console.error = (...a: unknown[]) => { const t = a.map(String).join(' '); if (PAGE_IS_WRONG.test(t)) said.push(t.slice(0, 600)); consoleError(...a); };

afterEach(() => {
  const wrong = said.splice(0);
  cleanup();
  resetFirebaseTestDouble();
  // Bug fix (test isolation): jsdom's localStorage persists across tests within the same
  // worker/file by default — harmless for the theme preference (nothing asserts on it), but a
  // real test-pollution risk now that AppContext.tsx persists cart/recvItems there keyed by
  // uid (see its own "crash recovery" comment) for real crash-recovery purposes: two different
  // test files signing in as the same fake uid ('u1', 'admin0', ...) would otherwise have the
  // SECOND one's cart/recvItems silently pre-populated from whatever the FIRST one left behind,
  // with no connection to the actual test being run. Every test starts from a clean slate.
  localStorage.clear();
  if (wrong.length) throw new Error('React warned about the page: ' + wrong[0]);
});
