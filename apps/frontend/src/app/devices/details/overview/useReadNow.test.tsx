import { act, renderHook } from '@testing-library/react';
import {
  ApiError,
  UseDevicesGetOneKeyFn,
  type DeviceDetailsDto,
  type DevicePartDto,
} from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReadNow } from './useReadNow';

const mutateAsync = vi.fn();
const toastError = vi.fn();
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesReadState: () => ({ mutateAsync }),
}));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: toastError }) }));
vi.mock('./useOverviewTranslations', () => ({ useOverviewTranslations: () => ({ t: (key: string) => key }) }));

const state = (key: string, readable = true) => ({ key, readable, reading: { available: false, value: null } });
const part = {
  key: 'main',
  states: [state('power'), state('energy'), state('name', false), state('voltage')],
} as unknown as DevicePartDto;
const other = { key: 'second', states: [state('power')] };
const device = { parts: [part, other] } as unknown as DeviceDetailsDto;
const key = UseDevicesGetOneKeyFn({ path: { provider: 'shelly', deviceId: 's-1' } });

function setup() {
  const client = new QueryClient();
  client.setQueryData(key, device);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, hook: renderHook(() => useReadNow('shelly', 's-1', part), { wrapper }) };
}
const valueOf = (client: QueryClient, partKey: string, stateKey: string) =>
  client
    .getQueryData<DeviceDetailsDto>(key)
    ?.parts.find(({ key: each }) => each === partKey)
    ?.states.find(({ key: each }) => each === stateKey)?.reading.value;

afterEach(() => {
  mutateAsync.mockReset();
  toastError.mockReset();
});

it('asks for one readable value after the other, never for several at once', async () => {
  let open = 0;
  let mostOpen = 0;
  mutateAsync.mockImplementation(async ({ body }) => {
    mostOpen = Math.max(mostOpen, ++open);
    await new Promise((resolve) => setTimeout(resolve, 1));
    open--;
    return { ...body, reading: { available: true, value: body.state } };
  });
  const { client, hook } = setup();
  expect(hook.result.current.canRead).toBe(true);
  await act(() => hook.result.current.readNow());
  expect(mutateAsync.mock.calls.map(([{ body }]) => body.state)).toEqual(['power', 'energy', 'voltage']);
  expect(mostOpen).toBe(1);
  expect(valueOf(client, 'main', 'voltage')).toBe('voltage');
  expect(valueOf(client, 'main', 'name')).toBeNull();
  expect(valueOf(client, 'second', 'power')).toBeNull();
  expect(hook.result.current.isReading).toBe(false);
});

it('keeps what was read, stops at the first failure and says when the user may not ask', async () => {
  mutateAsync
    .mockImplementationOnce(async ({ body }) => ({ ...body, reading: { available: true, value: 7 } }))
    .mockRejectedValueOnce(
      new ApiError({} as never, { status: 403, body: { message: 'Forbidden' }, url: '' } as never, 'Forbidden'),
    );
  const { client, hook } = setup();
  await act(() => hook.result.current.readNow());
  expect(mutateAsync).toHaveBeenCalledTimes(2);
  expect(valueOf(client, 'main', 'power')).toBe(7);
  expect(toastError).toHaveBeenCalledWith({ title: 'values.readNowError', description: 'forbidden' });
  expect(hook.result.current.isReading).toBe(false);
});
