import { useDevicesGetReplacementKey } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useRefreshDevices } from './useRefreshDevices';

it('also asks again what stands for a device: a saved setting can link it to another one', async () => {
  const client = new QueryClient();
  const queryKey = [useDevicesGetReplacementKey, { path: { provider: 'shelly', deviceId: 'A1' } }];
  client.setQueryData(queryKey, { replacedBy: null });
  const { result } = renderHook(() => useRefreshDevices(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await result.current();
  expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
});
