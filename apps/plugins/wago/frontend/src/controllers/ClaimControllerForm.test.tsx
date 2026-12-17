import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClaimControllerForm } from './ClaimControllerForm';

const state = vi.hoisted(() => ({
  mutation: { mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null as Error | null },
}));
vi.mock('../api/queries', () => ({
  useClaimControllerMutation: () => state.mutation,
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.mutation.isPending = false;
  state.mutation.isError = false;
  state.mutation.error = null;
});
afterEach(cleanup);

function fill(label: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
}

it('submits the claim with the entered name and verifier and reports the enrolled controller', () => {
  state.mutation.mutate.mockImplementation((_variables, options) => options.onSuccess());
  const onClaimed = vi.fn();
  render(<ClaimControllerForm controllerId={4} onClaimed={onClaimed} onCancel={vi.fn()} />);
  fill('Controller name', 'Workshop CC100');
  fill('Physical pairing code or fingerprint', 'SHA256:pairing');
  fireEvent.click(screen.getByRole('button', { name: 'Verify and enroll' }));
  expect(state.mutation.mutate).toHaveBeenCalledWith(
    { id: 4, input: { name: 'Workshop CC100', verifier: 'SHA256:pairing' } },
    expect.objectContaining({ onSuccess: expect.any(Function) }),
  );
  expect(onClaimed).toHaveBeenCalledWith(4);
});

it('resets the mutation state and leaves on Cancel without claiming', () => {
  const onCancel = vi.fn();
  render(<ClaimControllerForm controllerId={4} onClaimed={vi.fn()} onCancel={onCancel} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(state.mutation.reset).toHaveBeenCalled();
  expect(onCancel).toHaveBeenCalled();
  expect(state.mutation.mutate).not.toHaveBeenCalled();
});

it('shows a claim error in a danger alert', async () => {
  state.mutation.isError = true;
  state.mutation.error = new Error('Pairing code rejected');
  render(<ClaimControllerForm controllerId={4} onClaimed={vi.fn()} onCancel={vi.fn()} />);
  const message = await screen.findByText('Pairing code rejected');
  expect(message.closest('.alert--danger')).toBeTruthy();
});
