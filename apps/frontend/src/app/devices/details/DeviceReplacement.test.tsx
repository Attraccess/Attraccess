import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceReplacement } from './DeviceReplacement';

const api = vi.hoisted(() => ({
  overview: {} as unknown,
  apply: vi.fn(),
  refreshDevices: vi.fn(),
  applied: null as null | (() => unknown),
  error: null as unknown,
  report: undefined as unknown,
}));

vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetReplacement: () => ({ data: api.overview }),
  useDevicesApplyReplacement: (_client: unknown, options: { onSuccess: () => unknown }) => {
    api.applied = options.onSuccess;
    return { mutate: api.apply, isPending: false, error: api.error, data: api.report };
  },
}));
vi.mock('../shared/useRefreshDevices', () => ({ useRefreshDevices: () => api.refreshDevices }));

afterEach(() => {
  cleanup();
  Object.assign(api, { error: null, report: undefined });
});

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
        waiting: 0,
        flows: [
          {
            flowId: 4,
            name: 'Night off',
            enabled: true,
            stopped: false,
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
  expect(screen.getByText('This device is now Kiln relay · Zigbee2MQTT')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open the Zigbee2MQTT page' }).getAttribute('href')).toBe(
    '/devices/zigbee2mqtt/0x1',
  );
  expect(screen.getByRole('link', { name: 'Night off' })).toBeTruthy();
  expect(screen.getByText('Action: No such action.')).toBeTruthy();
  expect(screen.getByText(/1 flow of a resource you may not see/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(api.apply).toHaveBeenCalledWith({ path: { provider: 'shelly', deviceId: 'A1' }, body: {} });
  // Banner, flow count and list show the outcome without a reload.
  void api.applied?.();
  expect(api.refreshDevices).toHaveBeenCalled();
});

it('says on the device that took over where the settings of the hardware are', () => {
  api.overview = {
    replacedBy: null,
    replaces: [{ provider: 'shelly', deviceId: 'A1', name: 'Kiln relay', providerName: 'Shelly' }],
    pending: [],
  };
  show();
  expect(screen.getByText(/Settings of the hardware itself stay there\./)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open the Shelly page' }).getAttribute('href')).toBe('/devices/shelly/A1');
});

it('says in the language of the user why the flows were not changed', () => {
  api.overview = { replacedBy: null, replaces: [], pending: [] };
  const answer = (status: number, body: object) => Object.assign(new Error('Conflict'), { status, body });
  api.error = answer(409, { message: 'raw', text: { en: 'Both devices have to be known.', de: 'Beide …' } });
  expect(show().container.textContent).toBe('Both devices have to be known.');
  cleanup();
  api.error = answer(403, { message: 'Forbidden resource' });
  expect(show().container.textContent).toBe('You are not allowed to change the flows of this device.');
});

it('names the flows whose change failed, which the overview alone would offer as if nothing happened', () => {
  api.overview = { replacedBy: null, replaces: [], pending: [] };
  const flow = { scope: 'global', resourceId: null, resourceName: null, enabled: true, stopped: false };
  const conflict = (code: string, en: string) => ({ nodeId: null, nodeType: null, code, text: { en, de: en } });
  api.report = {
    flows: [
      { ...flow, flowId: 1, name: 'Night off', status: 'conflict', conflicts: [conflict('failed', 'See the log.')] },
      { ...flow, flowId: 2, name: 'Billing', status: 'conflict', conflicts: [conflict('changed', 'It changed.')] },
    ],
  };
  show();
  expect(screen.getByRole('alert').textContent).toContain('Not every flow could be changed');
  expect(screen.getByText('See the log.')).toBeTruthy();
  expect(screen.queryByText('Billing')).toBeNull();
});
