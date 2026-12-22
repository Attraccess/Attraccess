// A "Set health state" step on the canvas names the device of a check name a device flow set, never its stored ID.
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ResourceFlowNodeType, type ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNodePreviewRows } from './index';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../../../../test-utils/sdk-mock';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

const node = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@xyflow/react', () => ({
  useNodeId: () => 'node',
  useNodesData: () => ({ id: 'node', data: node.data }),
}));

const schema = {
  type: ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET,
  configSchema: { properties: {} },
} as unknown as ResourceFlowNodeSchemaDto;
const IDENTIFIER = 'nodes.output.resource.health.set.preview.identifier';
const DEVICES = {
  providers: [{ key: 'shelly', name: 'Shelly', ready: true }],
  devices: [{ provider: 'shelly', providerName: 'Shelly', id: 'plug-1', name: 'Laser plug' }],
};

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(sdk.devicesGetAll).mockResolvedValue(sdkResult(DEVICES));
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

function identifierRow(identifier: string) {
  node.data = { identifier, status: 'unhealthy' };
  const { result } = renderHook(() => useNodePreviewRows({ schema, tNodeTranslations: (key) => key, resourceId: 6 }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return () => result.current.find((row) => row.label === IDENTIFIER) as { value: string };
}

it('shows the device and its provider instead of the stored check name', async () => {
  const row = identifierRow('device:shelly:plug-1');
  expect(row().value).toBe('Loading the device…');
  await waitFor(() => expect(row().value).toBe('Laser plug (Shelly)'));
});

it('shows a device that no longer exists as an unknown one, never by its ID', async () => {
  const row = identifierRow('device:shelly:gone-7');
  await waitFor(() => expect(row().value).toBe('Unknown device (Shelly)'));
  expect(row().value).not.toContain('gone-7');
});

it('shows a check name typed by hand as it is, without loading devices', () => {
  const row = identifierRow('laser-temperature');
  expect(row().value).toBe('laser-temperature');
  expect(sdk.devicesGetAll).not.toHaveBeenCalled();
});
