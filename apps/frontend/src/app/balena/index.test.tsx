import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalenaPage } from './index';

const state = vi.hoisted(() => ({ reboot: vi.fn(), shutdown: vi.fn() }));
vi.mock('@attraccess/react-query-client', () => ({
  useRebootHost: () => ({ mutateAsync: state.reboot }),
  useShutdownHost: () => ({ mutateAsync: state.shutdown }),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../components/toastProvider', () => ({ useToastMessage: () => toast }));
// The license gate has its own tests (ModuleLicenseGate.test.tsx); here the module is in effect.
vi.mock('../../components/licenseRefusal/ModuleLicenseGate', () => ({
  ModuleLicenseGate: ({ children }: { children: React.ReactNode }) => children,
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.reboot.mockResolvedValue(undefined);
  state.shutdown.mockResolvedValue(undefined);
  useTranslationState.setState({ language: 'en' });
});
afterEach(cleanup);

const actions = [
  {
    label: 'Reboot',
    title: 'Reboot the host machine?',
    message: 'Attraccess is unavailable until the host has restarted.',
    error: 'The host machine could not be rebooted.',
    mutation: () => state.reboot,
    other: () => state.shutdown,
  },
  {
    label: 'Shutdown',
    title: 'Shut down the host machine?',
    message: 'Attraccess stays unavailable until someone switches the host machine on again on site.',
    error: 'The host machine could not be shut down.',
    mutation: () => state.shutdown,
    other: () => state.reboot,
  },
];

async function openConfirmation(label: string, title: string) {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <BalenaPage />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('button', { name: label }));
  return { user, dialog: await screen.findByRole('alertdialog', { name: title }) };
}

describe.each(actions)('$label', ({ label, title, message, error, mutation, other }) => {
  it('runs only after the confirmation', async () => {
    const { user, dialog } = await openConfirmation(label, title);
    expect(dialog).toHaveTextContent(message);
    expect(mutation()).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: label }));

    expect(mutation()).toHaveBeenCalledOnce();
    expect(other()).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('does nothing when the confirmation is cancelled', async () => {
    const { user, dialog } = await openConfirmation(label, title);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mutation()).not.toHaveBeenCalled();
  });

  it('reports a failure and keeps the confirmation open', async () => {
    mutation().mockRejectedValue(new Error('offline'));
    const { user, dialog } = await openConfirmation(label, title);
    await user.click(within(dialog).getByRole('button', { name: label }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith({ title: error }));
    expect(screen.getByRole('alertdialog', { name: title })).toBeInTheDocument();
  });
});

it('shows the page in German', () => {
  useTranslationState.setState({ language: 'de' });
  render(
    <MemoryRouter>
      <BalenaPage />
    </MemoryRouter>,
  );
  expect(screen.getByText('Host-Rechner')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Neu starten' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Herunterfahren' })).toBeInTheDocument();
});
