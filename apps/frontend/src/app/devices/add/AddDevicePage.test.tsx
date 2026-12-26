import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePluginState from '../../plugins/plugin.state';
import { AddDevicePage } from './AddDevicePage';

const options = vi.hoisted(() => ({ entries: [] as object[] }));
vi.mock('./useDeviceKinds', () => ({ useDeviceKinds: () => options.entries }));

const entry = {
  owner: { pluginName: null, manifestName: null },
  kind: {
    provider: 'shelly',
    name: 'Shelly',
    description: 'On your network or new over Bluetooth',
    icon: null,
    render: ({ onAdded, onCancel }: { onAdded: (id: string) => void; onCancel: () => void }) => (
      <div>
        <button onClick={() => onAdded('abc')}>Finish</button>
        <button onClick={onCancel}>Quit</button>
      </div>
    ),
  },
};

const show = (path: string) => {
  const router = createMemoryRouter(
    [
      { path: '/devices/new/:provider', element: <AddDevicePage /> },
      { path: '*', element: <p>Elsewhere</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
};
beforeEach(() => usePluginState.setState({ isInitialized: true }));
afterEach(cleanup);

it('shows the steps of the option, and opens the new device when they finish', async () => {
  options.entries = [entry];
  const router = show('/devices/new/shelly');
  expect(screen.getByRole('heading', { level: 1, name: 'Add a new Shelly' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Finish' }));
  expect(router.state.location.pathname).toBe('/devices/shelly/abc');
});

it('takes the person back to the choice on cancel', async () => {
  options.entries = [entry];
  const router = show('/devices/new/shelly');
  await userEvent.click(screen.getByRole('button', { name: 'Quit' }));
  expect(router.state.location.pathname).toBe('/devices/new');
});

it('goes back to the choice over the back arrow', async () => {
  options.entries = [entry];
  const router = show('/devices/new/shelly');
  await userEvent.click(screen.getByRole('button', { name: 'Go back' }));
  expect(router.state.location.pathname).toBe('/devices/new');
});

it('keeps the page when the add page of a plugin throws', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  options.entries = [
    {
      ...entry,
      kind: {
        ...entry.kind,
        render: () => {
          throw new Error('broken plugin');
        },
      },
    },
  ];
  show('/devices/new/shelly');
  expect(screen.getByRole('heading', { level: 1, name: 'Add a new Shelly' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument();
  error.mockRestore();
});

it('does not say that a kind is unknown while plugins are still loading', () => {
  usePluginState.setState({ isInitialized: false });
  options.entries = [];
  show('/devices/new/shelly');
  expect(screen.getByLabelText('Loading the kind of device')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument();
  expect(screen.queryByText('This kind of device does not exist')).toBeNull();
  act(() => usePluginState.setState({ isInitialized: true }));
  expect(screen.queryByLabelText('Loading the kind of device')).toBeNull();
  expect(screen.getByText('This kind of device does not exist')).toBeInTheDocument();
});

it('says when no plugin offers the kind', () => {
  options.entries = [];
  show('/devices/new/gone');
  expect(screen.getByRole('heading', { level: 1, name: 'Add device' })).toBeInTheDocument();
  expect(screen.getByText('This kind of device does not exist')).toBeInTheDocument();
});
