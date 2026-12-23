import { describe, it, expect, vi, afterEach } from 'vitest';
import { flipList } from './flipList';

const rect = (top: number) => ({ top, bottom: top + 50, left: 0, right: 300, width: 300, height: 50, x: 0, y: top, toJSON: () => '' }) as DOMRect;
const proto = Element.prototype as unknown as { animate?: unknown };
const original = proto.animate;
afterEach(() => { proto.animate = original; document.body.innerHTML = ''; });

function list(order: string[]) {
  const box = document.createElement('div');
  const draw = (ids: string[]) => {
    const old = new Map([...box.children].map((c) => [(c as HTMLElement).dataset.flip!, c as HTMLElement]));
    box.replaceChildren(...ids.map((id, i) => {
      const el = old.get(id) ?? Object.assign(document.createElement('div'), {});
      el.dataset.flip = id;
      el.getBoundingClientRect = () => rect(i * 50);
      return el;
    }));
  };
  draw(order);
  document.body.append(box);
  return { box, draw };
}

describe('flipList', () => {
  it('just applies the change where there is no animation support', () => {
    proto.animate = undefined;
    const { box, draw } = list(['a', 'b']);
    flipList(box, () => draw(['b', 'a']));
    expect([...box.children].map((c) => (c as HTMLElement).dataset.flip)).toEqual(['b', 'a']);
  });

  it('slides a row from its old place, fades in a new one, and leaves unmoved rows alone', () => {
    const calls: [string, Keyframe[]][] = [];
    proto.animate = vi.fn(function (this: HTMLElement, k: Keyframe[]) { calls.push([this.dataset.flip!, k]); });
    const { box, draw } = list(['a', 'b', 'c']);
    flipList(box, () => draw(['a', 'c', 'n']));
    expect(calls.map((c) => c[0])).toEqual(['c', 'n']); // a did not move
    expect(calls[0]![1][0]).toMatchObject({ transform: 'translate(0px, 50px)', opacity: 1 }); // from row 3 to row 2
    expect(calls[1]![1][0]).toMatchObject({ opacity: 0 });
  });

  it('applies the change when there is no list on screen yet', () => {
    const update = vi.fn();
    flipList(null, update);
    expect(update).toHaveBeenCalledOnce();
  });
});
