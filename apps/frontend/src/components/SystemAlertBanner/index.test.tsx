import '@testing-library/jest-dom/vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemAlertDto, SystemAlertSeverity } from '@attraccess/react-query-client';
import { SystemAlertBanner } from './index';
import {
  setNotificationCentreOpen,
  useNotificationCentreOpenState,
} from '../../app/notifications/centre/useNotificationCentreOpenState';
import { resetHiddenSystemAlerts } from './useHiddenSystemAlerts';
import { NOTIFICATION_CENTRE_POLL_MS } from '../../app/notifications/centre/notificationCentrePolling';

const hoisted = vi.hoisted(() => ({
  alerts: [] as SystemAlertDto[],
  options: undefined as Record<string, unknown> | undefined,
  navigate: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useSystemAlertsListOpen: (_clientOptions: unknown, _key: unknown, options: Record<string, unknown>) => {
    hoisted.options = options;
    return { data: hoisted.alerts };
  },
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => hoisted.navigate }));

const alert = (overrides: Partial<SystemAlertDto>): SystemAlertDto => ({
  key: 'sso.oidc.resync_failed:provider:3',
  type: 'sso.oidc.resync_failed',
  severity: 'warning' as SystemAlertSeverity,
  title: 'Permission sync with Keycloak fails',
  body: 'Attraccess could not refresh permissions for 12 minutes.',
  link: '/settings/sso/providers/3',
  detail: 'HTTP 401',
  firstSeenAt: '2026-12-19T08:00:00Z',
  lastSeenAt: '2026-12-19T08:12:00Z',
  occurrenceCount: 4,
  openedAt: '2026-12-19T08:12:00Z',
  ...overrides,
});

describe('SystemAlertBanner', () => {
  beforeEach(() => {
    hoisted.alerts = [];
  });
  afterEach(() => {
    vi.clearAllMocks();
    act(() => {
      setNotificationCentreOpen(false);
      resetHiddenSystemAlerts();
    });
  });

  it('shows nothing while no system alert is open', () => {
    const { container } = render(<SystemAlertBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('disappears without a reload once the alert is resolved', () => {
    hoisted.alerts = [alert({})];
    const { container, rerender } = render(<SystemAlertBanner />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    hoisted.alerts = [];
    rerender(<SystemAlertBanner />);

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the open alerts fresh at most every minute and when the tab gets focus', () => {
    render(<SystemAlertBanner />);
    expect(hoisted.options).toMatchObject({ refetchInterval: NOTIFICATION_CENTRE_POLL_MS, refetchOnWindowFocus: true });
    expect(NOTIFICATION_CENTRE_POLL_MS).toBeLessThanOrEqual(60_000);
  });

  it('shows a warning alert with its detail and a way to fix it, and a way to hide it', async () => {
    hoisted.alerts = [alert({})];
    render(<SystemAlertBanner />);

    const banner = screen.getByRole('status');
    expect(banner).toHaveAttribute('data-severity', 'warning');
    expect(within(banner).getByText('Permission sync with Keycloak fails')).toBeInTheDocument();
    expect(within(banner).getByText('Error: HTTP 401')).toBeInTheDocument();
    expect(
      within(banner)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Fix it', 'Hide until the next reload']);

    await userEvent.setup().click(within(banner).getByRole('button', { name: 'Fix it' }));
    expect(hoisted.navigate).toHaveBeenCalledWith('/settings/sso/providers/3');
  });

  it('shows the critical alert first and points to the notification centre for the others', async () => {
    hoisted.alerts = [
      alert({}),
      alert({
        key: 'email.smtp.delivery_failed',
        severity: 'critical' as SystemAlertSeverity,
        title: 'Email cannot be sent',
        detail: null,
      }),
      alert({ key: 'mqtt.server.unreachable:server:1', title: 'MQTT broker unreachable' }),
    ];
    render(<SystemAlertBanner />);

    const banner = screen.getByRole('status');
    expect(banner).toHaveAttribute('data-severity', 'critical');
    expect(within(banner).getByText('Email cannot be sent')).toBeInTheDocument();
    expect(within(banner).queryByText('MQTT broker unreachable')).not.toBeInTheDocument();
    expect(within(banner).getByText('and 2 more system alerts')).toBeInTheDocument();

    let isOpen = false;
    function Probe() {
      isOpen = useNotificationCentreOpenState()[0];
      return null;
    }
    render(<Probe />);
    await userEvent.setup().click(within(banner).getByRole('button', { name: 'Show all' }));
    expect(isOpen).toBe(true);
  });
});
