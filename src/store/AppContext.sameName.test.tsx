// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useApp } from './AppContext';
import { MedText } from '../components/SameName';
import { asMedId } from '../types';
import { renderWithApp } from '../test-utils/renderWithApp';
import { signInAs, fireCollection, hasListener } from '../test-utils/firebaseTestDouble';

const med = (id: string, name: string) => ({ id, code: 'C-' + id, name, unit: 'เม็ด', floor: 40, parFloor: 100, parSub: 0, active: true, bin: 'A1', price: 1 });
function Harness() {
  const { state, pickAdjMed, setAdjQty, pickRecvMed, setRecvQty, setAdjSearch } = useApp();
  return (
    <div>
      <span data-testid="n">{state.meds.length}</span><span data-testid="adj">{(state.adjMed ?? '') + ':' + state.adjQty}</span><span data-testid="recv">{(state.recvMed ?? '') + ':' + state.recvQty}</span>
      {state.meds[0] && <p data-testid="name"><MedText m={state.meds[0]} /></p>}
      {['a', 'b'].map((x) => <button key={x} onClick={() => pickAdjMed(asMedId(x))}>{'adj-' + x}</button>)}<button onClick={() => setAdjQty('30')}>adj-30</button><button onClick={() => setAdjSearch('demo')}>type</button>
      {['a', 'b'].map((x) => <button key={x} onClick={() => pickRecvMed(asMedId(x))}>{'recv-' + x}</button>)}<button onClick={() => setRecvQty('30')}>recv-30</button>
    </div>
  );
}

describe('changing over to the other drug of the same name', () => {
  it('drops the amount typed for the first one, and keeps it when the same drug is pressed again', async () => {
    renderWithApp(<Harness />);
    const user = userEvent.setup(), press = (n: string) => user.click(screen.getByRole('button', { name: n }));
    await signInAs('u1', { role: 'admin', name: 'ผู้ทดสอบ', username: 'test' }); await waitFor(() => expect(hasListener('meds')).toBe(true));
    fireCollection('meds', [med('a', 'DEMOSEMIDE 40 mg เม็ด'), med('b', 'DEMOSEMIDE 500 mg เม็ด')]);
    await waitFor(() => expect(screen.getByTestId('n').textContent).toBe('2'));
    for (const k of ['adj', 'recv']) {
      await press(k + '-a'); await press(k + '-30'); expect(screen.getByTestId(k).textContent).toBe('a:30');
      await press(k + '-b'); expect(screen.getByTestId(k).textContent).toBe('b:');
    }
    await press('adj-30'); await press('adj-b'); expect(screen.getByTestId('adj').textContent).toBe('b:30');
    await press('type'); await press('adj-a'); expect(screen.getByTestId('adj').textContent).toBe('a:'); // the other way round: typing in the search box first
    expect(screen.getByTestId('name').querySelector('.sn-dose')!.textContent).toBe('40 mg'); // the provider feeds the marks
  });
});
