import { describe, it, expect } from 'vitest';
import { screen, waitFor, act } from '@testing-library/react';
import { useApp } from './AppContext';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs } from '../test-utils/firebaseTestDouble';
import { asMedId } from '../types';
let app: ReturnType<typeof useApp>;
const Probe = () => { app = useApp(); return <i data-testid="v">{(app.state.countInputs[asMedId('m1')] ?? '-') + '/' + (app.state.subCountInputs[asMedId('m1')] ?? '-')}</i>; };
describe('numbers counted but not saved', () => {
  it('come back after a reload, for the same account, each on its own side', async () => {
    const first = renderWithApp(<Probe />);
    await signInAs('u9', { role: 'pharm', name: 'ก', username: 'a' });
    act(() => { app.setCountInput(asMedId('m1'), '12'); app.setSubCountInput(asMedId('m1'), '34'); });
    await waitFor(() => expect(localStorage.getItem('opd-count-u9')).toContain('12'));
    first.unmount();
    renderWithApp(<Probe />);
    await signInAs('u9', { role: 'pharm', name: 'ก', username: 'a' });
    await waitFor(() => expect(screen.getByTestId('v').textContent).toBe('12/34'));
  });
});
