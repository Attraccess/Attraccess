import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MeterNameForm } from './MeterNameForm';

vi.mock('@attraccess/react-query-client', () => ({
  useCreateResourceMeter: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateResourceMeter: () => ({ isPending: false, mutateAsync: vi.fn() }),
  UseListResourceMetersKeyFn: () => ['meters'],
}));

afterEach(cleanup);

function mount(onClose = vi.fn(), onParentKey = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      {/* A drawer listens for its shortcuts on an ancestor of the form. */}
      <div onKeyDown={(event) => onParentKey(event.key)}>
        <MeterNameForm resourceId={1} onClose={onClose} />
      </div>
    </QueryClientProvider>,
  );
  return { onClose, onParentKey, input: screen.getByRole('textbox') };
}

it('closes the form on Escape instead of swallowing the key', () => {
  const { onClose, input } = mount();
  input.focus();

  fireEvent.keyDown(input, { key: 'Escape' });

  expect(onClose).toHaveBeenCalledWith(true);
});

it('lets other keys reach an ancestor, such as a drawer, and keeps Enter and Escape local', () => {
  const { onParentKey, input } = mount();

  fireEvent.keyDown(input, { key: 'Tab' });
  fireEvent.keyDown(input, { key: 'Escape' });

  expect(onParentKey).toHaveBeenCalledWith('Tab');
  expect(onParentKey).not.toHaveBeenCalledWith('Escape');
});
