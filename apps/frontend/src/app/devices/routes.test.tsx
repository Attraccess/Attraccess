import { cleanup, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { devicesRoutes } from './routes';

vi.mock('./list/DevicesPage', () => ({ DevicesPage: () => <p>All devices</p> }));
vi.mock('./add/AddDevicePage', () => ({ AddDevicePage: () => null }));
vi.mock('./details/DeviceDetailsPage', () => ({ DeviceDetailsPage: () => null }));
afterEach(cleanup);

it('takes a bookmark of the old Companion page to the list of PCs, without a step back to it', () => {
  const router = createMemoryRouter(
    devicesRoutes.map(({ path, element }) => ({ path, element })),
    { initialEntries: ['/devices', '/devices/companion'] },
  );
  render(<RouterProvider router={router} />);
  expect(router.state.location).toMatchObject({ pathname: '/devices', search: '?provider=companion' });
  expect(router.state.historyAction).toBe('REPLACE');
});
