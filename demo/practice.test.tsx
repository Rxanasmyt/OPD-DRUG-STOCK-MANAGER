import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { doc, setDoc } from 'firebase/firestore';
import App from '../src/App';
import { AppProvider } from '../src/store/AppContext';
import { LESSONS } from './lessons';
import { Practice } from './Practice';
import { startPractice } from './store';

vi.mock('firebase/app', () => import('../scripts/manual-shots/shims/app'));
vi.mock('firebase/auth', () => import('../scripts/manual-shots/shims/auth'));
vi.mock('firebase/firestore', () => import('../scripts/manual-shots/shims/firestore'));
vi.mock('../src/firebase', () => import('../scripts/manual-shots/shims/firebase'));

it('welcomes, signs in without a password, opens the real screens and ticks an exercise once it is done', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  startPractice(); expect(LESSONS.every((l) => !l.done((c) => (window as unknown as { __demo: { dump: (p: string) => never[] } }).__demo.dump(c), Date.now() - 1000))).toBe(true);
  render(<AppProvider><App /><Practice /></AppProvider>);
  const page = within(document.documentElement); // the strip stands beside <body>
  fireEvent.click(await page.findByRole('button', { name: 'เภสัชกร' }));
  expect(await page.findByRole('dialog', { name: 'บทฝึก' })).toHaveTextContent(LESSONS[0]!.title);
  const count = page.getByRole('button', { name: /^บทฝึก \d/ }); expect(count).toHaveTextContent('บทฝึก 0/' + LESSONS.length);
  await act(async () => { await setDoc(doc({} as never, 'returns', 'r1'), { ts: Date.now() + 5, medId: 'p1', qty: 1 }); });
  await waitFor(() => expect(count).toHaveTextContent('บทฝึก 1/'), { timeout: 3000 });
  expect(JSON.parse(localStorage.getItem('practice')!)).toMatchObject({ me: { uid: 'd-pharm' } }); // a reload goes on where it was
}, 30000);
