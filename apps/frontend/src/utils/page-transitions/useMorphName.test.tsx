import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useId } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { markMorphSource, setMorphId } from './morphStore';
import { MORPH_TITLE, useMorphName } from './useMorphName';

const renders: Record<string, number> = {};

function Row({ resourceId, label }: { resourceId: number; label: string }) {
  const instance = useId();
  const morph = useMorphName(resourceId, instance);
  renders[label] = (renders[label] ?? 0) + 1;
  return (
    <button data-named={morph.title === MORPH_TITLE} onClick={() => markMorphSource(resourceId, instance)}>
      {label}
    </button>
  );
}

function List() {
  return (
    <>
      <Row resourceId={4} label="drill in group A" />
      <Row resourceId={5} label="saw in group A" />
      <Row resourceId={4} label="drill in group B" />
    </>
  );
}

const named = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.dataset.named === 'true')
    .map((b) => b.textContent);

afterEach(() => act(() => setMorphId(null)));

describe('useMorphName', () => {
  it('names only the pressed copy of a resource listed twice, and re-renders only the rows that change', async () => {
    render(<List />);
    await userEvent.click(screen.getByText('drill in group B'));
    const before = { ...renders };
    act(() => setMorphId(4));
    expect(named()).toEqual(['drill in group B']);
    expect(renders['saw in group A']).toBe(before['saw in group A']);
    expect(renders['drill in group A']).toBe(before['drill in group A']);
  });

  it('names the first copy when the pressed one is gone (back to a list that mounts afresh)', () => {
    const { unmount } = render(<List />);
    act(() => markMorphSource(4, 'a row of an earlier list'));
    unmount();
    act(() => setMorphId(4));
    render(<List />);
    expect(named()).toEqual(['drill in group A']);
  });

  it('always names the single copy that has no instance (the detail header)', () => {
    function Header() {
      return <h1>{useMorphName(4).title ?? 'unnamed'}</h1>;
    }
    render(<Header />);
    expect(screen.getByRole('heading').textContent).toBe('unnamed');
    act(() => setMorphId(4));
    expect(screen.getByRole('heading').textContent).toBe(MORPH_TITLE);
  });
});
