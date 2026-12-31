import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemAlertDto, SystemAlertSeverity } from '@attraccess/react-query-client';
import { SystemAlertBanner } from './index';
import { SystemAlertIcon } from './SystemAlertIcon';
import { useForgetHiddenSystemAlertsOnSignOut } from './useForgetHiddenSystemAlertsOnSignOut';
import { resetHiddenSystemAlerts } from './useHiddenSystemAlerts';

const hoisted = vi.hoisted(() => ({
  alerts: [] as SystemAlertDto[],
  enabled: [] as unknown[],
  auth: { user: { id: 1 }, isAuthenticated: true, needsTwoFactorSetup: false },
}));

vi.mock('@attraccess/react-query-client', () => ({
  useSystemAlertsListOpen: (_clientOptions: unknown, _key: unknown, options: { enabled: boolean }) => {
    hoisted.enabled.push(options.enabled);
    return { data: hoisted.alerts };
  },
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => hoisted.auth }));

const mqtt: SystemAlertDto = {
  key: 'mqtt.server.unreachable:server:1',
  type: 'mqtt.server.unreachable',
  severity: 'warning' as SystemAlertSeverity,
  title: 'MQTT broker unreachable',
  body: 'Attraccess has not been connected for 5 minutes.',
  link: '/devices/mqtt/servers/1',
  detail: null,
  firstSeenAt: '2026-12-19T08:00:00Z',
  lastSeenAt: '2026-12-19T08:12:00Z',
  occurrenceCount: 4,
  openedAt: '2026-12-19T08:12:00Z',
};
const email: SystemAlertDto = {
  ...mqtt,
  key: 'email.smtp.delivery_failed',
  type: 'email.smtp.delivery_failed',
  severity: 'critical' as SystemAlertSeverity,
  title: 'Email cannot be sent',
};

/** Like the layout: no banner while signed out or in forced two-factor setup. */
function Page() {
  useForgetHiddenSystemAlertsOnSignOut();
  return (
    <>
      <SystemAlertIcon />
      {hoisted.auth.isAuthenticated && !hoisted.auth.needsTwoFactorSetup && <SystemAlertBanner />}
    </>
  );
}

const banner = () => screen.queryByRole('status');
const icon = () => screen.queryByRole('button', { name: /^Show \d+ system alert/ });
const hideButton = () => screen.getByRole('button', { name: 'Hide until the next reload' });

describe('SystemAlertIcon', () => {
  const user = userEvent.setup();

  /** Renders the page with these alerts and hides them; `update` shows what the next answer of the server changes. */
  async function openHidden(alerts: SystemAlertDto[]) {
    hoisted.alerts = alerts;
    const { rerender } = render(<Page />);
    await user.click(hideButton());
    expect(banner()).toBeNull();
    return {
      update: (next: SystemAlertDto[]) => {
        hoisted.alerts = next;
        rerender(<Page />);
      },
    };
  }

  beforeEach(() => {
    hoisted.alerts = [];
    hoisted.enabled = [];
    hoisted.auth = { user: { id: 1 }, isAuthenticated: true, needsTwoFactorSetup: false };
  });
  afterEach(() => act(() => resetHiddenSystemAlerts()));

  it('is absent, and asks for no alerts, while nothing is hidden', () => {
    hoisted.alerts = [mqtt];
    render(<SystemAlertIcon />);

    expect(icon()).toBeNull();
    expect(hoisted.enabled).toEqual([false]);
  });

  it('replaces the hidden banner and brings it back, by keyboard, with the focus on the control that took over', async () => {
    hoisted.alerts = [mqtt];
    render(<Page />);
    expect(icon()).toBeNull();

    act(() => hideButton().focus());
    await user.keyboard('{Enter}');
    expect(banner()).toBeNull();
    expect(icon()).toHaveAccessibleName('Show 1 system alert');
    expect(icon()).toHaveAttribute('data-severity', 'warning');
    expect(icon()).toHaveTextContent('');
    expect(icon()).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(banner()).toHaveTextContent('MQTT broker unreachable');
    expect(icon()).toBeNull();
    expect(hideButton()).toHaveFocus();
  });

  it('shows the number of alerts and the highest severity', async () => {
    await openHidden([mqtt, email]);

    expect(icon()).toHaveAccessibleName('Show 2 system alerts');
    expect(icon()).toHaveTextContent('2');
    expect(icon()).toHaveAttribute('data-severity', 'critical');
  });

  it('keeps the banner hidden when a hidden alert only has new counters or texts', async () => {
    const { update } = await openHidden([mqtt]);

    update([{ ...mqtt, lastSeenAt: '2026-12-19T09:00:00Z', occurrenceCount: 9, body: 'For 53 minutes.' }]);

    expect(banner()).toBeNull();
    expect(icon()).toBeInTheDocument();
  });

  it('returns with a new alert, even if a hidden one is more severe, and hides both the next time', async () => {
    const { update } = await openHidden([email]);

    update([email, mqtt]);
    expect(banner()).toHaveTextContent('MQTT broker unreachable');
    expect(banner()).toHaveTextContent('and 1 more system alert');
    expect(icon()).toBeNull();

    await user.click(hideButton());
    expect(banner()).toBeNull();
    expect(icon()).toHaveAccessibleName('Show 2 system alerts');
  });

  it('returns when a resolved alert opens again', async () => {
    const { update } = await openHidden([mqtt]);

    update([{ ...mqtt, openedAt: '2026-12-19T10:00:00Z' }]);

    expect(banner()).toBeInTheDocument();
    expect(icon()).toBeNull();
  });

  it('disappears with the banner once every alert is resolved', async () => {
    const { update } = await openHidden([mqtt]);

    update([]);

    expect(banner()).toBeNull();
    expect(icon()).toBeNull();
  });

  it.each([
    ['signing out', { user: { id: 1 }, isAuthenticated: false, needsTwoFactorSetup: false }],
    ['forced two-factor setup', { user: { id: 1 }, isAuthenticated: true, needsTwoFactorSetup: true }],
  ])('forgets what was hidden on %s', async (_reason, auth) => {
    const { update } = await openHidden([mqtt]);

    hoisted.auth = auth;
    update([mqtt]);
    expect(icon()).toBeNull();
    expect(hoisted.enabled.at(-1)).toBe(false);

    hoisted.auth = { user: { id: 1 }, isAuthenticated: true, needsTwoFactorSetup: false };
    update([mqtt]);
    expect(banner()).toBeInTheDocument();
  });

  it('forgets what was hidden when another person is signed in without a signed-out state in between', async () => {
    const { update } = await openHidden([mqtt]);

    hoisted.auth = { ...hoisted.auth, user: { id: 2 } };
    update([mqtt]);

    expect(banner()).toBeInTheDocument();
    expect(icon()).toBeNull();
  });

  it('hands the focus over when alerts, not a click, swap the icon and the banner', async () => {
    const { update } = await openHidden([mqtt]);
    expect(icon()).toHaveFocus();

    update([mqtt, email]);
    expect(hideButton()).toHaveFocus();

    act(() => screen.getByRole('button', { name: 'Fix it' }).focus());
    update([mqtt]);
    expect(icon()).toHaveFocus();
  });

  it('moves the focus after a click that did not focus the button, as in Safari', () => {
    hoisted.alerts = [mqtt];
    render(<Page />);

    act(() => hideButton().click());
    expect(icon()).toHaveFocus();

    act(() => icon()?.blur());
    act(() => icon()?.click());
    expect(hideButton()).toHaveFocus();
  });

  it('leaves the focus alone when it was elsewhere, or when the focused icon went without a replacement', async () => {
    const { update } = await openHidden([mqtt]);

    act(() => icon()?.blur());
    update([mqtt, email]);
    expect(document.body).toHaveFocus();

    await user.click(hideButton());
    expect(icon()).toHaveFocus();
    update([]);
    await act(async () => undefined);
    update([mqtt]);
    expect(banner() ?? icon()).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});
