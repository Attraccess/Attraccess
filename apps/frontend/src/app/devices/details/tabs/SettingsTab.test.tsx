import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsTab } from './SettingsTab';

vi.mock('../settings/GeneralCard', () => ({ GeneralCard: () => <div>general card</div> }));
vi.mock('../../ui/useDeviceUis', () => ({
  useDeviceUis: () => [
    {
      ui: {
        provider: 'http',
        sections: [{ key: 'form', title: 'Device', render: () => <div>the form</div> }],
      },
    },
  ],
}));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => vi.fn() }));
vi.mock('./PluginPart', () => ({ PluginPart: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock('../toPluginDevice', () => ({ toPluginDevice: (device: unknown) => device }));

const device = (provider: string) => ({ provider, id: 'a', name: 'Lamp' }) as unknown as DeviceDetailsDto;
afterEach(cleanup);

it('leaves out the General card for a HTTP device, whose form has the name', () => {
  render(<SettingsTab device={device('http')} />);
  expect(screen.queryByText('general card')).not.toBeInTheDocument();
  expect(screen.getByText('the form')).toBeInTheDocument();
});

it('shows the General card first for the devices of other providers', () => {
  render(<SettingsTab device={device('shelly')} />);
  expect(screen.getByText('general card')).toBeInTheDocument();
});
