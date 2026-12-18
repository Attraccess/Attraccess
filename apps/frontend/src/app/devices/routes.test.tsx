import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { devicesRoutes } from './routes';

const LIST = {
  data: {
    devices: [
      { provider: 'mqtt', id: 'd-1' },
      { provider: 'http', id: 'd-2' },
    ],
  },
};
const api = vi.hoisted(() => ({ list: {} as object }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetAll: () => api.list,
}));
vi.mock('./add/AddDevicePage', () => ({ AddDevicePage: () => <p>add</p> }));
vi.mock('./details/DeviceDetailsPage', () => ({ DeviceDetailsPage: () => <p>details</p> }));
vi.mock('./list/DevicesPage', () => ({ DevicesPage: () => <p>list</p> }));

const go = async (from: string) => {
  const router = createMemoryRouter(
    devicesRoutes.map(({ path, element }) => ({ path, element })),
    { initialEntries: [from] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(router.state.location.pathname).not.toBe(from.split('?')[0]));
  return router.state.location.pathname;
};
afterEach(() => {
  cleanup();
  api.list = LIST;
});
api.list = LIST;

it.each([
  ['/devices/custom/d-1', '/devices/mqtt/d-1'],
  ['/devices/custom/d-2/edit', '/devices/http/d-2/settings'],
  ['/devices/custom/d-2/details', '/devices/http/d-2'],
  ['/devices/custom/gone', '/devices'],
  ['/devices/custom/new', '/devices/new'],
  ['/devices/custom/find', '/devices/new/mqtt'],
  ['/devices/new/shelly/network', '/devices/new/shelly'],
  ['/devices/mqtt/d-1/details', '/devices/mqtt/d-1'],
])('sends %s to %s', async (from, to) => {
  expect(await go(from)).toBe(to);
});

it('names what it waits for while it finds out which kind an old device is now', () => {
  api.list = {};
  const router = createMemoryRouter(
    devicesRoutes.map(({ path, element }) => ({ path, element })),
    { initialEntries: ['/devices/custom/d-1'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(screen.getByLabelText('Opening the device…')).toBeInTheDocument();
});
