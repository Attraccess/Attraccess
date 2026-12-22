import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DeviceSection, PluginDeviceDetails } from '@attraccess/plugins-frontend-sdk';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsTab } from './SettingsTab';

const state = vi.hoisted(() => ({ uis: [] as object[], refresh: vi.fn() }));
vi.mock('../settings/GeneralCard', () => ({ GeneralCard: () => <div>general card</div> }));
vi.mock('../settings/PictureCard', () => ({ PictureCard: () => <div>picture card</div> }));
vi.mock('../../ui/useDeviceUis', () => ({ useDeviceUis: () => state.uis }));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => state.refresh }));

const device = (provider: string) =>
  ({ provider, id: 'a', name: 'Lamp', health: { state: 'reachable' } }) as unknown as PluginDeviceDetails;
const owner = (provider: string, sections: DeviceSection[]) => ({
  ui: { provider, kinds: [], sections },
  pluginName: provider,
  manifestName: null,
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('leaves out the General card for an HTTP device, whose form has the name', () => {
  state.uis = [owner('http', [{ key: 'form', title: 'Device', layout: 'bare', render: () => <div>the form</div> }])];
  render(<SettingsTab device={device('http')} />);
  expect(screen.queryByText('general card')).not.toBeInTheDocument();
  expect(screen.getByText('the form')).toBeInTheDocument();
  expect(screen.getByText('picture card')).toBeInTheDocument();
});

it('leaves it out for an MQTT device too, and shows its own form bare', () => {
  state.uis = [owner('mqtt', [{ key: 'form', title: 'Device', layout: 'bare', render: () => <div>mqtt form</div> }])];
  render(<SettingsTab device={device('mqtt')} />);
  expect(screen.queryByText('general card')).not.toBeInTheDocument();
  expect(screen.getByText('mqtt form')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Device' })).toBeNull();
});

it('shows General first, then the sections of the plugin in titled cards, each saving on its own', async () => {
  const seen = vi.fn();
  state.uis = [
    owner('shelly', [
      {
        key: 'password',
        title: 'Password',
        render: ({ deviceId, device: plugged, onSaved }) => {
          seen(deviceId, plugged.name);
          return <button onClick={onSaved}>Save password</button>;
        },
      },
      { key: 'hidden', title: 'Hidden', isVisible: () => false, render: () => <div>hidden section</div> },
      {
        key: 'broken',
        title: 'Broken',
        isVisible: () => {
          throw new Error('boom');
        },
        render: () => <div>broken section</div>,
      },
    ]),
  ];
  render(<SettingsTab device={device('shelly')} />);
  expect(screen.getByText('general card')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Password' })).toBeInTheDocument();
  expect(seen).toHaveBeenCalledWith('a', 'Lamp');
  expect(screen.queryByText('hidden section')).toBeNull();
  expect(screen.queryByText('broken section')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(state.refresh).toHaveBeenCalled();
});

it('leaves the page working when the render of a section throws, without an empty card', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const crash = () => {
    throw new Error('plugin bug');
  };
  state.uis = [
    owner('shelly', [
      { key: 'crash', title: 'Crash', render: crash },
      { key: 'bare-crash', title: 'Bare crash', layout: 'bare', render: crash },
      { key: 'fine', title: 'Fine', render: () => <div>fine section</div> },
    ]),
  ];
  render(<SettingsTab device={device('shelly')} />);
  expect(screen.getByText('general card')).toBeInTheDocument();
  expect(screen.getByText('fine section')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Crash' })).toBeNull();
  expect(console.error).toHaveBeenCalled();
});

it('shows only General for a device whose provider plugs in nothing', () => {
  state.uis = [];
  render(<SettingsTab device={device('wago')} />);
  expect(screen.getByText('general card')).toBeInTheDocument();
});
