import { ApiError } from '@attraccess/react-query-client';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationPreferencesForm } from './index';
import userEvent from '@testing-library/user-event';
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    hasPermission: (permission: string) => hoisted.permissions.includes(permission),
  }),
}));
const hoisted = vi.hoisted(() => ({
  mutate: vi.fn(),
  mutationOptions: {} as { onError: (error: unknown) => void },
  invalidateQueries: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  successToast: vi.fn(),
  errorToast: vi.fn(),
  isPending: false,
  license: { valid: true, modules: ['maintenance', 'attractap'] } as { valid: boolean; modules: string[] } | undefined,
  preferences: {
    categories: [
      { category: 'messages', channels: { email: true, push: false, toast: true } },
      { category: 'maintenance_requests', channels: { email: true, push: false, toast: true } },
      { category: 'resource_health', channels: { email: true, push: true, toast: false } },
    ],
  },
  pushState: {
    isSupported: true,
    permission: 'granted' as NotificationPermission,
    isSubscribed: true,
    isBusy: false,
    isLoadingKey: false,
    publicKey: 'AQID',
  },
  locale: 'en',
  permissions: [] as string[],
}));

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: hoisted.invalidateQueries }),
  };
});

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: ({ en, de }: { en: Record<string, unknown>; de: Record<string, unknown> }) => ({
      t: (key: string) => {
        const translations = hoisted.locale === 'de' ? de : en;
        const value = key.split('.').reduce<unknown>((current, part) => {
          if (current && typeof current === 'object' && part in current) {
            return (current as Record<string, unknown>)[part];
          }
          return undefined;
        }, translations);
        return typeof value === 'string' ? value : key;
      },
    }),
  }))()),
  ...(await (() => ({
    LabeledSwitch: ({ children, isSelected, isDisabled, onChange, ...props }: Record<string, unknown>) => (
      <button
        type="button"
        aria-pressed={Boolean(isSelected)}
        disabled={Boolean(isDisabled)}
        onClick={() => (onChange as (value: boolean) => void)?.(!isSelected)}
        {...props}
      >
        {children as React.ReactNode}
      </button>
    ),
  }))()),
}));

vi.mock('@attraccess/react-query-client', () => ({
  ApiError: class ApiError extends Error {
    body?: unknown;
  },
  NotificationCategory: {
    MESSAGES: 'messages',
    MAINTENANCE_REQUESTS: 'maintenance_requests',
    RESOURCE_USAGE_NOTES: 'resource_usage_notes',
    RESOURCE_HEALTH: 'resource_health',
    RESOURCE_TAKEOVER: 'resource_takeover',
    RESOURCE_SESSION_ENDED: 'resource_session_ended',
    RESOURCE_SESSION_ENDING_SOON: 'resource_session_ending_soon',
    NFC_CARDS: 'nfc_cards',
    PROJECT_INVITATIONS: 'project_invitations',
    ACCESS_CHANGES: 'access_changes',
    ACCOUNT_SECURITY: 'account_security',
    SYSTEM_ALERTS: 'system_alerts',
  },
  UseNotificationsGetPreferencesKeyFn: () => ['NotificationsServiceNotificationsGetPreferences'],
  useNotificationsGetPreferences: () => ({ data: hoisted.preferences, isLoading: false }),
  useNotificationsUpdatePreferences: (_mutationKey: unknown, options: typeof hoisted.mutationOptions) => {
    hoisted.mutationOptions = options;
    return { mutate: hoisted.mutate, isPending: hoisted.isPending };
  },
  useGetLicenseInformation: () => ({ data: hoisted.license }),
}));

vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: hoisted.successToast, error: hoisted.errorToast }),
}));

vi.mock('../../../hooks/usePushNotifications', () => ({
  usePushNotifications: () => ({
    ...hoisted.pushState,
    subscribe: hoisted.subscribe,
    unsubscribe: hoisted.unsubscribe,
  }),
}));

function renderForm() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationPreferencesForm />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  hoisted.permissions = [];
  hoisted.mutate.mockReset();
  hoisted.invalidateQueries.mockReset();
  hoisted.subscribe.mockReset().mockResolvedValue(true);
  hoisted.unsubscribe.mockReset().mockResolvedValue(true);
  hoisted.successToast.mockReset();
  hoisted.errorToast.mockReset();
  hoisted.isPending = false;
  hoisted.pushState.isSupported = true;
  hoisted.pushState.permission = 'granted';
  hoisted.pushState.isSubscribed = true;
  hoisted.pushState.isBusy = false;
  hoisted.pushState.isLoadingKey = false;
  hoisted.locale = 'en';
  hoisted.license = { valid: true, modules: ['maintenance', 'attractap'] };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('NotificationPreferencesForm', () => {
  it.each([
    ['an invalid key that lists maintenance', { valid: false, modules: ['maintenance'] }],
    ['a failed license load', undefined],
    ['a valid key without maintenance', { valid: true, modules: [] as string[] }],
  ])('hides the maintenance categories for %s', (_name, license) => {
    hoisted.license = license;
    renderForm();

    expect(screen.queryByText('Maintenance requests')).not.toBeInTheDocument();
    expect(screen.getAllByText('Messages').length).toBeGreaterThan(0);
  });

  it('renders notification channel labels above each grouped category list', () => {
    renderForm();

    const generalLabels = screen.getByTestId('notification-channel-labels-general');
    expect(within(generalLabels).queryByText('Notification')).not.toBeInTheDocument();
    expect(within(generalLabels).getByText('Email')).toBeInTheDocument();
    expect(within(generalLabels).getByText('Push')).toBeInTheDocument();
    expect(within(generalLabels).getByText('In-app')).toBeInTheDocument();
    expect(screen.getByTestId('notification-channel-labels-resourceManagers')).toBeInTheDocument();

    expect(screen.getByTestId('notification-preferences-mobile')).toBeInTheDocument();
    expect(screen.getByTestId('notification-preferences-mobile')).toHaveTextContent('Maintenance requests');
    expect(screen.getByTestId('notification-preferences-mobile')).toHaveTextContent('Email');
    expect(screen.getByTestId('notification-preferences-mobile')).toHaveTextContent('Push');
    expect(screen.getByTestId('notification-preferences-mobile')).toHaveTextContent('In-app');
  });

  it('groups notification categories by relevant audience without hiding them', () => {
    renderForm();

    const general = screen.getByTestId('notification-group-general');
    expect(within(general).getByText('All users')).toBeInTheDocument();
    expect(within(general).getByText('Notifications every user may receive.')).toBeInTheDocument();
    expect(within(general).getByText('Messages')).toBeInTheDocument();
    expect(within(general).getByText('RFID cards')).toBeInTheDocument();
    expect(within(general).getByText('Project invitations')).toBeInTheDocument();
    expect(within(general).getByText('Access changes')).toBeInTheDocument();
    expect(within(general).getByText('Account security')).toBeInTheDocument();

    const resourceManagers = screen.getByTestId('notification-group-resourceManagers');
    expect(within(resourceManagers).getByText('Introducers and maintainers')).toBeInTheDocument();
    expect(
      within(resourceManagers).getByText('Notifications for users who manage or supervise resources.'),
    ).toBeInTheDocument();
    expect(within(resourceManagers).getByText('Maintenance requests')).toBeInTheDocument();
    expect(within(resourceManagers).getByText('Resource health')).toBeInTheDocument();

    // Without system alerts nothing is left for admins only.
    expect(screen.queryByTestId('notification-group-admins')).not.toBeInTheDocument();
  });

  it('offers system alerts only to the people who can fix SSO, email or MQTT problems', () => {
    const { unmount } = renderForm();
    expect(screen.queryByText('System alerts')).not.toBeInTheDocument();
    unmount();

    hoisted.permissions = ['resources.update'];
    renderForm();

    const admins = screen.getByTestId('notification-group-admins');
    expect(within(admins).getByText('System alerts')).toBeInTheDocument();
    expect(within(admins).getByText('Notifications tied to system-level permissions.')).toBeInTheDocument();
    expect(within(admins).queryByText('Access changes')).not.toBeInTheDocument();
  });

  it.each([
    [['maintenance', 'sso'], true],
    [['maintenance'], false],
  ])('counts the SSO permission for system alerts only with the sso module (%j)', (modules, isOffered) => {
    hoisted.license = { valid: true, modules };
    hoisted.permissions = ['system.sso.manage'];
    renderForm();
    expect(screen.queryByText('System alerts') !== null).toBe(isOffered);
  });

  it('hides the NFC card category without the attractap module', () => {
    hoisted.license = { valid: true, modules: ['maintenance'] };
    renderForm();

    expect(screen.queryByText('RFID cards')).not.toBeInTheDocument();
    expect(screen.getAllByText('Messages').length).toBeGreaterThan(0);
  });

  it('renders the German RFID card label and description', () => {
    hoisted.locale = 'de';

    renderForm();

    const general = screen.getByTestId('notification-group-general');
    expect(within(general).getByText('RFID-Karten')).toBeInTheDocument();
    expect(
      within(general).getByText('Wenn eine Ihrer RFID-Karten registriert, aktiviert, deaktiviert oder gelöscht wird.'),
    ).toBeInTheDocument();
  });

  it('updates a single channel for the selected category', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByTestId('notifications-maintenance_requests-email'));

    expect(hoisted.mutate).toHaveBeenCalledWith({
      body: { category: 'maintenance_requests', channels: { email: false } },
    });
  });

  it('lists the categories a plugin declares under the plugin name and updates them by their namespaced key', async () => {
    const original = hoisted.preferences;
    hoisted.preferences = {
      ...original,
      pluginCategories: [
        {
          category: 'plugin.reservations.bookings',
          pluginName: 'reservations',
          label: { en: 'Bookings', de: 'Buchungen' },
          channels: { email: true, push: false, toast: true },
        },
      ],
    } as typeof original;
    try {
      const user = userEvent.setup();
      renderForm();

      expect(screen.getByRole('heading', { name: 'reservations' })).toBeInTheDocument();
      expect(screen.getAllByText('Bookings').length).toBeGreaterThan(0);
      expect(screen.getByTestId('notifications-plugin.reservations.bookings-email')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await user.click(screen.getByTestId('notifications-plugin.reservations.bookings-email'));

      expect(hoisted.mutate).toHaveBeenCalledWith({
        body: { category: 'plugin.reservations.bookings', channels: { email: false } },
      });
    } finally {
      hoisted.preferences = original;
    }
  });

  it('enables a push preference without subscribing this device', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByTestId('notifications-maintenance_requests-push'));

    await waitFor(() => expect(hoisted.mutate).toHaveBeenCalled());
    expect(hoisted.subscribe).not.toHaveBeenCalled();
    expect(hoisted.mutate).toHaveBeenCalledWith({
      body: { category: 'maintenance_requests', channels: { push: true } },
    });
  });

  it('keeps switches enabled while a preference update is pending', () => {
    hoisted.isPending = true;

    renderForm();

    expect(screen.getByTestId('notifications-maintenance_requests-email')).not.toBeDisabled();
    expect(screen.getByTestId('notifications-maintenance_requests-push')).not.toBeDisabled();
    expect(screen.getByTestId('notifications-maintenance_requests-toast')).not.toBeDisabled();
  });

  it('shows enabled push preferences even when this browser is not subscribed', () => {
    hoisted.pushState.permission = 'default';
    hoisted.pushState.isSubscribed = false;

    renderForm();

    expect(screen.getByTestId('notifications-resource_health-push')).toHaveAttribute('aria-pressed', 'true');
  });

  it('requires an explicit action to enable this device after deferring the prompt', async () => {
    hoisted.pushState.isSubscribed = false;
    hoisted.pushState.permission = 'default';
    localStorage.setItem('push-permission-dismissed:1', 'true');
    renderForm();
    expect(hoisted.subscribe).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Enable on this device' }));
    expect(hoisted.subscribe).toHaveBeenCalledTimes(1);
  });

  it('explains a blocked browser permission without requesting it again', () => {
    hoisted.pushState.permission = 'denied';
    hoisted.pushState.isSubscribed = false;
    renderForm();
    expect(screen.getByText(/Notifications are blocked for this site/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable on this device' })).not.toBeInTheDocument();
    expect(hoisted.subscribe).not.toHaveBeenCalled();
  });

  it('shows actionable feedback if explicit subscription fails', async () => {
    hoisted.pushState.isSubscribed = false;
    hoisted.subscribe.mockResolvedValue(false);
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Enable on this device' }));
    await waitFor(() =>
      expect(hoisted.errorToast).toHaveBeenCalledWith({
        title: 'Could not enable push notifications. Please check your browser notification permissions.',
      }),
    );
  });

  it('can register an existing browser subscription for this account and retry a failed registration', async () => {
    // A previous account or failed upsert may leave a browser subscription behind.
    hoisted.pushState.isSubscribed = true;
    hoisted.pushState.permission = 'granted';
    hoisted.subscribe.mockRejectedValueOnce(new Error('Registration failed')).mockResolvedValueOnce(true);
    renderForm();
    expect(hoisted.subscribe).not.toHaveBeenCalled();
    expect(screen.queryByText('Push notifications are enabled on this device.')).not.toBeInTheDocument();
    const enable = screen.getByRole('button', { name: 'Enable on this device' });
    await userEvent.click(enable);
    await waitFor(() => expect(hoisted.errorToast).toHaveBeenCalledTimes(1));
    expect(hoisted.successToast).not.toHaveBeenCalled();
    await userEvent.click(enable);
    await waitFor(() =>
      expect(hoisted.successToast).toHaveBeenCalledWith({
        title: 'Push notifications are enabled on this device.',
      }),
    );
    expect(hoisted.subscribe).toHaveBeenCalledTimes(2);
  });
});

it('shows single-category validation errors with a fallback for unusable server messages', () => {
  renderForm();
  const failure = (message: unknown) =>
    Object.assign(
      new ApiError(
        { method: 'PATCH', url: '/preferences' },
        { url: '/preferences', ok: false, status: 400, statusText: 'Bad Request', body: undefined },
        'Rejected',
      ),
      { body: { message } },
    );
  for (const [error, title] of [
    [failure(['Denied', 'Other']), 'Denied'],
    [failure('Not permitted'), 'Not permitted'],
    [failure('  '), 'Could not update notification preferences'],
    [{}, 'Could not update notification preferences'],
  ] as const) {
    act(() => hoisted.mutationOptions.onError(error));
    expect(hoisted.errorToast).toHaveBeenLastCalledWith({ title });
  }
});
