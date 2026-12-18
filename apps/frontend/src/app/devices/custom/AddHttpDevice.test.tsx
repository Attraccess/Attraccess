import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { AddHttpDevice } from './AddHttpDevice';

const api = vi.hoisted(() => ({ create: vi.fn(), discover: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useHttpDevicesCreateOne: () => ({ mutateAsync: api.create }),
  useMqttDevicesDiscover: () => ({ mutate: api.discover }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

let onAdded: Mock<(deviceId: string) => void>;
let onCancel: Mock<() => void>;
const show = () => {
  const router = createMemoryRouter([{ path: '*', element: <AddHttpDevice onAdded={onAdded} onCancel={onCancel} /> }]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const cy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;

beforeEach(() => {
  api.create.mockReset();
  api.create.mockResolvedValue({ id: 'new-id' });
  onAdded = vi.fn();
  onCancel = vi.fn();
});
afterEach(cleanup);

it('shows the template of HTTP devices right away, and the empty start, without any search', () => {
  show();
  expect(screen.getByRole('button', { name: 'Switch (HTTP)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start empty' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /MQTT/ })).toBeNull();
  expect(screen.queryByText(/Found on/)).toBeNull();
  expect(api.discover).not.toHaveBeenCalled();
  expect(cy('device-server-select')).toBeNull();
});

it('can be left from the first screen, which has no way back', async () => {
  show();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  await press('Cancel');
  expect(onCancel).toHaveBeenCalledOnce();
});

it('goes back from a template to the ways to start', async () => {
  show();
  await press('Switch (HTTP)');
  await press('Back');
  expect(screen.getByRole('button', { name: 'Start empty' })).toBeInTheDocument();
});

it('asks only the questions of the template, then adds the pre-filled device', async () => {
  show();
  await press('Switch (HTTP)');
  fireEvent.change(cy('device-template-address'), { target: { value: 'http://192.168.1.20' } });
  fireEvent.change(cy('device-template-onPath'), { target: { value: '/on' } });
  fireEvent.change(cy('device-template-offPath'), { target: { value: '/off' } });
  await press('Continue');
  await press('Create device');
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
  expect(api.create.mock.calls[0][0].body.definition).toMatchObject({
    connections: [{ baseUrl: 'http://192.168.1.20' }],
    actions: [{ key: 'on' }, { key: 'off' }],
  });
});

it('starts empty and adds the device that was defined', async () => {
  show();
  await press('Start empty');
  fireEvent.change(document.querySelector('[data-cy="device-field-name"]') as HTMLElement, {
    target: { value: 'Gate' },
  });
  fireEvent.change(document.querySelector('[data-cy="device-field-connections.0.baseUrl"]') as HTMLElement, {
    target: { value: 'http://gate.local' },
  });
  await press('Create device');
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
  expect(api.create.mock.calls[0][0].body).toMatchObject({
    name: 'Gate',
    definition: { connections: [{ baseUrl: 'http://gate.local' }] },
  });
});
