import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePluginState from '../../plugins/plugin.state';
import { AddDevicePicker } from './AddDevicePicker';

const state = vi.hoisted(() => ({ entries: [] as object[] }));
vi.mock('./useDeviceKinds', async (original) => ({
  ...(await original<typeof import('./useDeviceKinds')>()),
  useDeviceKinds: () => state.entries,
}));

const entry = (provider: string, name: string, description: string, keywords: string[] = []) => ({
  owner: {},
  kind: { provider, name, description, icon: null, keywords, render: () => null },
});
const kinds = [
  entry('http', 'HTTP device', 'A device you reach over HTTP.'),
  entry('mqtt', 'MQTT device', 'A device that talks over one of your MQTT servers.', ['tasmota']),
  entry('shelly', 'Shelly', 'On your network or new over Bluetooth'),
];
const show = (onClose = vi.fn()) =>
  render(
    <MemoryRouter>
      <AddDevicePicker isOpen onClose={onClose} />
    </MemoryRouter>,
  );
beforeEach(() => usePluginState.setState({ isInitialized: true }));
afterEach(cleanup);

it('has exactly one entry per kind, without groups, templates or find entries', () => {
  state.entries = kinds;
  show();
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/devices/new/http',
    '/devices/new/mqtt',
    '/devices/new/shelly',
  ]);
  expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
});

it('narrows the kinds by the search, also by keywords, and says when nothing matches', async () => {
  state.entries = kinds;
  show();
  await userEvent.type(screen.getByRole('searchbox'), 'tasmota');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByRole('link', { name: /MQTT device/ })).toBeInTheDocument();
  await userEvent.type(screen.getByRole('searchbox'), 'zzz');
  expect(screen.getByText('Nothing matches your search.')).toBeInTheDocument();
});

it('does not say that nothing matches while plugins are still loading', async () => {
  usePluginState.setState({ isInitialized: false });
  state.entries = kinds.slice(0, 2);
  show();
  await userEvent.type(screen.getByRole('searchbox'), 'shelly');
  expect(screen.getByLabelText('Loading the kinds of device')).toBeInTheDocument();
  expect(screen.queryByText('Nothing matches your search.')).toBeNull();
  act(() => usePluginState.setState({ isInitialized: true }));
  expect(screen.queryByLabelText('Loading the kinds of device')).toBeNull();
  expect(screen.getByText('Nothing matches your search.')).toBeInTheDocument();
});

it('says when nothing can be added', () => {
  state.entries = [];
  show();
  expect(screen.getByText(/Nothing can be added/)).toBeInTheDocument();
});

it('closes when a kind is opened', async () => {
  state.entries = kinds;
  const onClose = vi.fn();
  show(onClose);
  await userEvent.click(screen.getByRole('link', { name: /Shelly/ }));
  expect(onClose).toHaveBeenCalled();
});
