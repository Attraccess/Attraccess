import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceReplacementReport } from './DeviceReplacementReport';

// The generated API client, which the flow links' module also loads, is not built where this library is tested.
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows: vi.fn() }));
afterEach(cleanup);

const flow = (flowId: number, name: string, status: 'converted' | 'convertible' | 'conflict') => ({
  flowId,
  name,
  status,
  enabled: true,
  stopped: false,
  scope: 'global' as const,
  resourceId: null,
  resourceName: null,
  conflicts: [] as { nodeId: string; nodeType: string; code: string; text: { en: string; de: string } }[],
});

const show = (flows: ReturnType<typeof flow>[], hidden = { converted: 0, conflicts: 0 }) =>
  render(
    <MemoryRouter>
      <DeviceReplacementReport flows={flows} hidden={hidden} />
    </MemoryRouter>,
  );

it('lists the flows by what happens to them, with the reason for those that stay', () => {
  const stays = flow(2, 'Billing', 'conflict');
  stays.conflicts = [
    {
      nodeId: 'a',
      nodeType: 'processing.device.read-state',
      code: 'state_differs',
      text: { en: 'Other unit', de: '' },
    },
    { nodeId: '', nodeType: '', code: 'stopped', text: { en: 'Stopped for repair', de: '' } },
  ];
  show([flow(1, 'Night', 'converted'), stays, flow(3, 'Start', 'convertible')]);

  expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
    'Changed flows',
    'These flows will be changed',
    'Flows that stay as they are',
  ]);
  expect(screen.getByRole('link', { name: 'Billing' })).toHaveAttribute('target', '_blank');
  expect(screen.getByText('Step: Other unit')).toBeInTheDocument();
  expect(screen.getByText('Stopped for repair')).toBeInTheDocument();
});

it('says which flows are off or stopped', () => {
  show([
    { ...flow(1, 'Night', 'converted'), enabled: false },
    { ...flow(2, 'Billing', 'conflict'), stopped: true },
    flow(3, 'Start', 'converted'),
  ]);
  const items = screen.getAllByRole('listitem').map((item) => item.textContent);
  expect(items).toEqual(['Night · switched off', 'Start', expect.stringMatching(/^Billing · \w+/)]);
});

it('counts flows the person may not see, and says when no flow uses the device', () => {
  show([], { converted: 1, conflicts: 2 });
  expect(screen.getByText('1 more flow of a resource you may not see.')).toBeInTheDocument();
  expect(screen.getByText('2 flows of resources you may not see stay as they are.')).toBeInTheDocument();
  cleanup();
  show([]);
  expect(screen.getByText('No flow uses the device.')).toBeInTheDocument();
});
