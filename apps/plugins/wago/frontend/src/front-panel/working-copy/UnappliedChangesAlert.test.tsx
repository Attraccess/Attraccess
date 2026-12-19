import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UnappliedChangesAlert } from './UnappliedChangesAlert';

const discard = vi.fn();
const panel = () => ({
  ready: true,
  dirty: true,
  busy: false,
  applying: false,
  pending: false,
  conflict: false,
  discard,
  apply: vi.fn(),
});

beforeEach(() => {
  vi.clearAllMocks();
  discard.mockResolvedValue(undefined);
  useTranslationState.setState({ language: 'en' });
});
afterEach(cleanup);

async function openDiscard() {
  render(<UnappliedChangesAlert panel={panel()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  return screen.findByRole('alertdialog', { name: 'Discard unapplied changes?' });
}

it('discards unapplied changes only after the confirmation', async () => {
  const dialog = await openDiscard();
  expect(within(dialog).getByText(/All changes you have not applied to the controller are lost/)).toBeTruthy();
  expect(discard).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

  await waitFor(() => expect(discard).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

it('keeps the changes when the confirmation is dismissed', async () => {
  const dialog = await openDiscard();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep changes' }));

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(discard).not.toHaveBeenCalled();
});

it('keeps the confirmation open when discarding fails', async () => {
  discard.mockRejectedValue(new Error('Could not load controller configuration'));
  const dialog = await openDiscard();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

  await waitFor(() => expect(discard).toHaveBeenCalledOnce());
  expect(await within(dialog).findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('Could not discard changes.'),
  );
  expect(screen.getByRole('alertdialog', { name: 'Discard unapplied changes?' })).toBeTruthy();
});

it.each([{ busy: true }, { pending: true }])('cannot be started while another change is running (%o)', (state) => {
  render(<UnappliedChangesAlert panel={{ ...panel(), ...state }} />);
  expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(true);
});
