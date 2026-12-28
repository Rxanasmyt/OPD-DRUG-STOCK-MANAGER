// What stands under the attach box when the reader of the file could not be loaded.
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { AttachQueue } from './AttachQueue';
import { useApp } from '../store/AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs } from '../test-utils/firebaseTestDouble';
import { READER_LOST_TEXT } from '../utils/attach';

let why = READER_LOST_TEXT;
vi.mock('../utils/attach', async (orig) => ({ ...(await orig<typeof import('../utils/attach')>()), sortFiles: async (files: File[]) => files.map((file) => ({ file, door: null, why })) }));
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return <AttachQueue door="slip" />; };

describe('AttachQueue', () => {
  it('offers to load the app again only when it was the reader that did not arrive', async () => {
    renderWithApp(<Probe />);
    await signInAs('u1', { role: 'pharm', name: 'ทดสอบ', username: 't' });
    await act(async () => { await app.attachFiles([new File(['x'], 'slip.pdf')]); });
    await waitFor(() => expect(screen.getByTestId('attach-notes')).toHaveTextContent('slip.pdf'));
    expect(screen.getByTestId('reader-reload')).toHaveTextContent('โหลดหน้าแอปใหม่');
    fireEvent.click(screen.getByRole('button', { name: 'ปิดข้อความนี้' }));
    expect(screen.queryByTestId('attach-notes')).toBeNull();
    why = 'ไฟล์ว่างเปล่า';
    await act(async () => { await app.attachFiles([new File([''], 'a.pdf')]); });
    await waitFor(() => expect(screen.getByTestId('attach-notes')).toHaveTextContent('ไฟล์ว่างเปล่า'));
    expect(screen.queryByTestId('reader-reload')).toBeNull();
  });
});
