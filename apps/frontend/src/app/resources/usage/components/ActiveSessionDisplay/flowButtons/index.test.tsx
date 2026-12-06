import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FlowButtons } from '.';

const state = vi.hoisted(() => ({ refetch: vi.fn() }));

vi.mock('../../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ apiError: vi.fn() }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetButtons: () => ({
    data: [{ id: 'blink', data: { label: 'Blink beacon' } }],
    refetch: state.refetch,
  }),
  usePressButton: (_key: unknown, options: Record<'onMutate' | 'onError', (...args: unknown[]) => void>) => ({
    mutate: (variables: unknown) => {
      options.onMutate(variables);
      options.onError(new Error('UNKNOWN_BUTTON_ID'), variables);
    },
  }),
}));

describe('FlowButtons', () => {
  it('reads the buttons again when a press is refused, as its flow may be off by now', async () => {
    render(<FlowButtons resourceId={7} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Blink beacon' }));

    expect(state.refetch).toHaveBeenCalledOnce();
  });
});
