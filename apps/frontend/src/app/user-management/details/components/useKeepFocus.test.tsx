import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeepFocus } from './useKeepFocus';

function Page({ isDisabled }: Readonly<{ isDisabled: boolean | undefined }>) {
  useKeepFocus(isDisabled);
  return (
    <>
      <h1 tabIndex={-1}>Mira</h1>
      <button type="button" key={String(isDisabled)}>
        {isDisabled ? 'Enable' : 'Disable'}
      </button>
    </>
  );
}

describe('useKeepFocus', () => {
  afterEach(() => vi.useRealTimers());

  it('moves focus to the heading when the action removed the focused button', () => {
    vi.useFakeTimers();
    const view = render(<Page isDisabled={false} />);
    view.getByRole('button').focus();

    view.rerender(<Page isDisabled />);
    act(() => void vi.runAllTimers());

    expect(document.activeElement).toBe(view.getByRole('heading'));
  });

  it('leaves the focus alone when the data only arrived', () => {
    vi.useFakeTimers();
    const view = render(<Page isDisabled={undefined} />);

    view.rerender(<Page isDisabled={false} />);
    act(() => void vi.runAllTimers());

    expect(document.activeElement).toBe(document.body);
  });
});
