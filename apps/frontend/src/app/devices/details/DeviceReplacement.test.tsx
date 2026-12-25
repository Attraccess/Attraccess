import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceReplacement } from './DeviceReplacement';

const api = vi.hoisted(() => ({ overview: {} as unknown, apply: vi.fn() }));

vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetReplacement: () => ({ data: api.overview, refetch: vi.fn() }),
  useDevicesApplyReplacement: () => ({ mutate: api.apply, isPending: false, error: null }),
}));

afterEach(cleanup);

const show = () =>
  render(
    <MemoryRouter>
      <DeviceReplacement provider="shelly" deviceId="A1" />
    </MemoryRouter>,
  );

it('shows nothing for a device that has nothing to do with another one', () => {
  api.overview = { replacedBy: null, replaces: [], pending: [] };
  expect(show().container.textContent).toBe('');
});

it('links the other device and keeps the flows that stay as they are until another try', () => {
  api.overview = {
    replacedBy: { provider: 'zigbee2mqtt', deviceId: '0x1', name: 'Kiln relay', providerName: 'Zigbee2MQTT' },
    replaces: [],
    pending: [
      {
        from: { provider: 'shelly', deviceId: 'A1' },
        to: { provider: 'zigbee2mqtt', deviceId: '0x1' },
        hidden: { converted: 0, conflicts: 1 },
        flows: [
          {
            flowId: 4,
            name: 'Night off',
            scope: 'global',
            resourceId: null,
            resourceName: null,
            status: 'conflict',
            conflicts: [{ nodeId: 'n', nodeType: 'output.device.action', code: 'x', text: { en: 'No such action.' } }],
          },
        ],
      },
    ],
  };
  show();
  expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/devices/zigbee2mqtt/0x1');
  expect(screen.getByRole('link', { name: 'Night off' })).toBeTruthy();
  expect(screen.getByText('Action: No such action.')).toBeTruthy();
  expect(screen.getByText(/1 flow of a resource you may not see/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(api.apply).toHaveBeenCalledWith({ path: { provider: 'shelly', deviceId: 'A1' }, body: {} });
});
