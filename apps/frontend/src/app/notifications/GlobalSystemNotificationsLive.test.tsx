import '@testing-library/jest-dom/vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { GlobalSystemNotificationsLive } from './GlobalSystemNotificationsLive';

const hoisted = vi.hoisted(() => ({
  onUpdate: undefined as ((event: unknown) => void) | undefined,
  infoToast: vi.fn(),
  warningToast: vi.fn(),
  errorToast: vi.fn(),
  navigate: vi.fn(),
  user: { id: 1 },
}));

vi.mock('../../utils/live-updates', () => ({
  useLiveUpdates: ({
    topic,
    onUpdate,
    enabled,
  }: {
    topic: string;
    onUpdate: (event: unknown) => void;
    enabled?: boolean;
  }) => {
    hoisted.onUpdate = onUpdate;
    return { topic, enabled };
  },
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: hoisted.user }),
}));

vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ info: hoisted.infoToast, warning: hoisted.warningToast, error: hoisted.errorToast }),
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => hoisted.navigate };
});

beforeEach(() => {
  hoisted.onUpdate = undefined;
  hoisted.infoToast.mockReset();
  hoisted.warningToast.mockReset();
  hoisted.errorToast.mockReset();
  hoisted.navigate.mockReset();
  hoisted.user = { id: 1 };
});

describe('GlobalSystemNotificationsLive', () => {
  it('shows a toast for live system notifications', () => {
    render(<GlobalSystemNotificationsLive />, { wrapper: MemoryRouter });

    hoisted.onUpdate?.({
      category: 'messages',
      title: 'alice',
      body: 'Hello there',
      url: '/messages?conversation=10',
    });

    expect(hoisted.infoToast).toHaveBeenCalledWith({
      title: 'alice',
      description: 'Hello there',
      duration: 5000,
      action: expect.objectContaining({ label: 'Open' }),
    });
  });

  it('shows a system alert as a warning or an error toast, by its severity', () => {
    render(<GlobalSystemNotificationsLive />, { wrapper: MemoryRouter });

    hoisted.onUpdate?.({ category: 'system_alerts', title: 'SSO', body: 'Re-sync fails', severity: 'warning' });
    hoisted.onUpdate?.({ category: 'system_alerts', title: 'SMTP', body: 'Email fails', severity: 'critical' });

    expect(hoisted.warningToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'SSO' }));
    expect(hoisted.errorToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'SMTP' }));
    expect(hoisted.infoToast).not.toHaveBeenCalled();
  });

  it('keeps every other notification an info toast, even one sent as a warning', () => {
    render(<GlobalSystemNotificationsLive />, { wrapper: MemoryRouter });

    hoisted.onUpdate?.({ category: 'account_security', title: 'Session taken over', severity: 'warning' });
    hoisted.onUpdate?.({ category: 'plugin.fabreader.card_low', title: 'Card low', severity: 'critical' });

    expect(hoisted.infoToast).toHaveBeenCalledTimes(2);
    expect(hoisted.warningToast).not.toHaveBeenCalled();
    expect(hoisted.errorToast).not.toHaveBeenCalled();
  });

  it('labels the toast action in the interface language', () => {
    useTranslationState.setState({ language: 'de' });
    try {
      render(<GlobalSystemNotificationsLive />, { wrapper: MemoryRouter });

      hoisted.onUpdate?.({ category: 'messages', title: 'alice', url: '/messages' });

      expect(hoisted.infoToast).toHaveBeenCalledWith(
        expect.objectContaining({ action: expect.objectContaining({ label: 'Öffnen' }) }),
      );
    } finally {
      useTranslationState.setState({ language: 'en' });
    }
  });

  it('opens the target URL when the toast action is clicked', () => {
    render(<GlobalSystemNotificationsLive />, { wrapper: MemoryRouter });

    hoisted.onUpdate?.({
      title: 'Project invitation',
      body: 'You were invited to Project A',
      url: '/projects/1',
    });

    const toastOptions = hoisted.infoToast.mock.calls[0][0];
    toastOptions.action.onClick();

    expect(hoisted.navigate).toHaveBeenCalledWith('/projects/1');
  });
});
