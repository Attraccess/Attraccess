import { FLOW_NODE_PREVIEW_QUERY_KEY } from '@attraccess/plugins-frontend-sdk';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useNodePreviewRows } from './index';
import * as sdk from '@attraccess/react-query-client/sdk';
import { sdkResult } from '../../../../../../test-utils/sdk-mock';

vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);

const node = vi.hoisted(() => ({ id: 'node' as string | null, data: { value: true } as Record<string, unknown> }));
vi.mock('@xyflow/react', () => ({
  useNodeId: () => node.id,
  useNodesData: () => (node.id ? { id: node.id, data: node.data } : null),
}));
const schema: ResourceFlowNodeSchemaDto = {
  type: 'plugin.example.command',
  inputs: ['input'],
  outputs: ['output'],
  isInput: false,
  isOutput: true,
  supportedByResource: true,
  supportedFlowScopes: ['resource', 'global'],
  configSchema: { dynamic: true, properties: {}, preview: [] },
};
let client: QueryClient;
const pending: Array<{ resolve: (schema: ResourceFlowNodeSchemaDto) => void; reject: (error: Error) => void }> = [];
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  node.id = 'node';
  node.data = { value: true };
  pending.length = 0;
  vi.mocked(sdk.resolveNodePreview).mockImplementation(
    () =>
      new Promise((resolve, reject) =>
        pending.push({ resolve: (schema) => resolve(sdkResult(schema)), reject }),
      ) as ReturnType<typeof sdk.resolveNodePreview>,
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function mount(currentSchema = schema) {
  return renderHook(
    () =>
      useNodePreviewRows({
        schema: currentSchema,
        tNodeTranslations: (key) => key,
        resourceId: 6,
        owner: { kind: 'resource', resourceId: 6, flowId: 3 },
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}
function response(value: string): ResourceFlowNodeSchemaDto {
  return { ...schema, configSchema: { ...schema.configSchema, preview: [{ label: 'Action', value }] } };
}

it('resolves saved configuration and never displays a late response for a previous selection', async () => {
  const { result, rerender } = mount();
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(sdk.resolveNodePreview).toHaveBeenCalledWith(
    expect.objectContaining({
      path: { resourceId: 6, flowId: 3, nodeType: schema.type },
      body: { config: { value: true } },
    }),
  );
  node.data = { value: false };
  rerender();
  await waitFor(() => expect(pending).toHaveLength(2));
  expect(result.current).toEqual([{ label: 'preview.configuration', value: 'preview.loading' }]);
  await act(async () => pending[1].resolve(response('Turn OFF')));
  await waitFor(() => expect(result.current).toEqual([{ label: 'Action', value: 'Turn OFF' }]));
  await act(async () => pending[0].resolve(response('Turn ON')));
  expect(result.current).toEqual([{ label: 'Action', value: 'Turn OFF' }]);
  node.data = { value: false, channelId: 'another-channel' };
  rerender();
  expect(result.current).toEqual([{ label: 'preview.configuration', value: 'preview.loading' }]);
});

it('shows an unavailable summary after a failed refresh instead of stale resolved names', async () => {
  const { result } = mount();
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].resolve(response('Turn ON')));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'Turn ON' }));
  act(() => {
    void client.invalidateQueries({ queryKey: FLOW_NODE_PREVIEW_QUERY_KEY });
  });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1].reject(new Error('unavailable')));
  await waitFor(() =>
    expect(result.current).toEqual([{ label: 'preview.configuration', value: 'preview.unavailable' }]),
  );
});

it('does not resolve catalog cards or plugins that did not opt in', () => {
  node.id = null;
  const catalog = mount();
  expect(catalog.result.current).toEqual([]);
  catalog.unmount();
  node.id = 'node';
  mount({ ...schema, configSchema: { dynamic: true, properties: {} } });
  expect(sdk.resolveNodePreview).not.toHaveBeenCalled();
});

it('does not refetch stale previews on focus or reconnect, but refreshes after invalidation', async () => {
  const { result } = mount();
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].resolve(response('Turn ON')));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'Turn ON' }));
  const query = client.getQueryCache().find({ queryKey: FLOW_NODE_PREVIEW_QUERY_KEY, exact: false });
  expect(query).toBeDefined();
  query?.setState({ dataUpdatedAt: Date.now() - 60_000 });
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  expect(pending).toHaveLength(1);
  act(() => {
    void client.invalidateQueries({ queryKey: FLOW_NODE_PREVIEW_QUERY_KEY });
  });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1].resolve(response('New channel name')));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'New channel name' }));
  focusManager.setFocused(undefined);
});

it('updates localized rows when the language changes without another schema request', async () => {
  useTranslationState.setState({ language: 'en' });
  const { result } = mount();
  await waitFor(() => expect(pending).toHaveLength(1));
  const localized = response('Turn OFF');
  localized.configSchema.preview = [
    { label: 'Action', value: 'Turn OFF', translations: { de: { label: 'Aktion', value: 'Ausschalten' } } },
  ];
  await act(async () => pending[0].resolve(localized));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'Turn OFF' }));
  act(() => useTranslationState.setState({ language: 'de' }));
  expect(result.current[0]).toEqual({ label: 'Aktion', value: 'Ausschalten' });
  expect(pending).toHaveLength(1);
  act(() => useTranslationState.setState({ language: 'en' }));
});

it.each(['focus', 'reconnect'])(
  'recovers a failed preview on %s without refetching successful previews',
  async (event) => {
    const { result } = mount();
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0].reject(new Error('temporary outage')));
    await waitFor(() =>
      expect(result.current).toEqual([{ label: 'preview.configuration', value: 'preview.unavailable' }]),
    );
    await act(async () => {
      if (event === 'focus') {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      } else {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      }
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[1].resolve(response('Recovered')));
    await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'Recovered' }));
  },
);

it('refreshes a visible summary after a delayed applied revision without a publication callback', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { result } = mount();
  await waitFor(() => expect(pending).toHaveLength(1));
  await act(async () => pending[0].resolve(response('Old applied name')));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'Old applied name' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1].resolve(response('New applied name')));
  await waitFor(() => expect(result.current[0]).toEqual({ label: 'Action', value: 'New applied name' }));
});

it.each([
  [1, 'Energy'],
  [2, 'preview.meterMissing'],
  [undefined, '-'],
])('shows the meter %s of a metering node as %s', async (meterId, shown) => {
  node.data = { meterId };
  vi.mocked(sdk.listResourceMeters).mockResolvedValue(
    sdkResult([{ id: 1, name: 'Energy' }]) as Awaited<ReturnType<typeof sdk.listResourceMeters>>,
  );
  const type = 'output.resource.metering.report';
  const { result } = mount({ ...schema, type, configSchema: { properties: {} } });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await waitFor(() => expect(result.current[0]).toEqual({ label: `nodes.${type}.config.meterId.label`, value: shown }));
});
