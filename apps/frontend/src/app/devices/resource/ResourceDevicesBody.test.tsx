import '@testing-library/jest-dom/vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ResourceDevicesBody } from './ResourceDevicesBody';
import { useDevicesSection } from './useDevicesSection';

const api = vi.hoisted(() => ({ answer: {} as object }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useResourceDevicesGetAll: () => api.answer,
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
afterEach(cleanup);

const text = (en: string) => ({ en, de: en });
const device = {
  provider: 'shelly',
  providerName: 'Shelly',
  id: 's',
  name: 'Plug',
  type: 'plug',
  health: { state: 'reachable', reason: null, since: null },
  attention: [],
  missing: null,
  values: [
    {
      part: 'one',
      partName: text('Socket 1'),
      state: 'on',
      name: text('On'),
      type: 'boolean',
      options: [],
      reading: { available: true, value: true, reason: null, lastKnown: null },
    },
  ],
  nodes: [
    { flowId: 7, flowName: 'Start', flowEnabled: true, nodeId: 'a', missing: null },
    { flowId: 8, flowName: 'Old', flowEnabled: false, nodeId: 'b', missing: null },
  ],
};
const show = () =>
  render(
    <MemoryRouter>
      <ResourceDevicesBody resourceId={5} />
    </MemoryRouter>,
  );

it('shows each device with the values the flows use and the way to their nodes', () => {
  api.answer = { data: { devices: [device] } };
  show();
  const row = document.querySelector('[data-cy="resource-device"]');
  expect(row).toHaveTextContent('Reachable');
  expect(row).toHaveTextContent('Socket 1, OnOn');
  expect(row).toHaveTextContent('Old (switched off)');
  expect(screen.getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/resources/5/flows/7?node=a');
});

it('no longer claims that a device is reachable when asking again failed', () => {
  api.answer = { data: { devices: [device] }, isError: true };
  show();
  expect(screen.getByText('Unknown')).toBeInTheDocument();
  expect(screen.getByText(/could not be read again/)).toBeInTheDocument();
  const { result } = renderHook(() => useDevicesSection({ resourceId: 5 }));
  expect(result.current.summary?.value).toBe('State unknown');
});

it('has no tile without devices', () => {
  api.answer = { data: { devices: [] } };
  expect(renderHook(() => useDevicesSection({ resourceId: 5 })).result.current).toEqual({ isEmpty: true });
});
