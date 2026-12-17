// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeviceInfoCards } from './DeviceInfoCards';

// Vitest runs without globals here, so testing-library's auto-cleanup is off.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DeviceInfoCards', () => {
  it('renders device info as readable fields instead of raw JSON textareas', () => {
    render(
      <DeviceInfoCards
        info={{
          generation: 2,
          fetchedAt: '2026-06-12T15:00:00.000Z',
          status: {
            wifi: { sta_ip: '192.168.1.50', ssid: 'Workshop WiFi', rssi: -58 },
            'switch:0': { output: true, apower: 42.5, voltage: 231.2, current: 0.18 },
            sys: { uptime: 12345, ram_free: 103424 },
          },
          config: {
            sys: { device: { name: 'Workshop Dimmer' }, location: { tz: 'Europe/Amsterdam' } },
          },
        }}
      />,
    );

    expect(screen.getByText('Workshop Dimmer')).toBeInTheDocument();
    expect(screen.getByText('192.168.1.50')).toBeInTheDocument();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByText('42.5 W')).toBeInTheDocument();
    expect(screen.queryByDisplayValue(/switch:0/)).not.toBeInTheDocument();
  });

  it('reads Gen1 status through arrays (relays/meters)', () => {
    render(
      <DeviceInfoCards
        info={{
          generation: 1,
          fetchedAt: '2026-06-12T15:00:00.000Z',
          status: {
            relays: [{ ison: true }],
            meters: [{ power: 12.3 }],
          },
          config: {},
        }}
      />,
    );

    expect(screen.getAllByText('On').length).toBeGreaterThan(0);
    expect(screen.getByText('12.3 W')).toBeInTheDocument();
  });
});
