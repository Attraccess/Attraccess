import { act, cleanup, renderHook } from '@testing-library/react';
import { ApiError } from '@attraccess/react-query-client';
import { afterEach, expect, it, vi } from 'vitest';
import { useRunDeviceAction } from './useRunDeviceAction';

const mutateAsync = vi.fn();
const toastError = vi.fn();
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesRunAction: () => ({ mutateAsync }),
}));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: toastError }) }));
vi.mock('./useOverviewTranslations', () => ({ useOverviewTranslations: () => ({ t: (key: string) => key }) }));

const refusal = (status: number, body: object) =>
  new ApiError({} as never, { status, body, url: '', ok: false, statusText: '' } as never, 'Refused');

afterEach(() => {
  cleanup();
  mutateAsync.mockReset();
  toastError.mockReset();
});

const target = { provider: 'http', deviceId: 'a', part: 'main' };

it('runs an action once when it is pressed twice before the first run is over', async () => {
  let finish: (value: unknown) => void = () => undefined;
  mutateAsync.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { result } = renderHook(() => useRunDeviceAction(target));
  await act(async () => {
    void result.current.run('unlock', {}, true);
    void result.current.run('unlock', {}, true);
    finish({ outcome: 'confirmed', reason: null, durationMs: 1 });
  });
  expect(mutateAsync).toHaveBeenCalledTimes(1);
  expect(mutateAsync).toHaveBeenCalledWith({
    path: { provider: 'http', deviceId: 'a' },
    body: { part: 'main', action: 'unlock', arguments: {}, confirmed: true },
  });
  expect(result.current.results.unlock).toEqual({ outcome: 'confirmed', reason: null, durationMs: 1 });
  await act(async () => {
    mutateAsync.mockResolvedValue({ outcome: 'confirmed', reason: null, durationMs: 1 });
    await result.current.run('unlock', {}, false);
  });
  expect(mutateAsync).toHaveBeenCalledTimes(2);
  expect(mutateAsync.mock.calls[1][0].body).not.toHaveProperty('confirmed');
});

it('says plainly that the user may not do this on the device when the API answers 403', async () => {
  mutateAsync.mockRejectedValue(refusal(403, { message: 'Forbidden resource' }));
  const { result } = renderHook(() => useRunDeviceAction({ ...target, provider: 'mqtt' }));
  await act(() => result.current.run('unlock', {}, false));
  expect(toastError).toHaveBeenCalledWith({ title: 'actions.failed', description: 'forbidden' });
  expect(result.current.running).toBeNull();
});

it('passes on what the server says for any other failure', async () => {
  mutateAsync.mockRejectedValue(refusal(400, { message: 'Level is missing' }));
  const { result } = renderHook(() => useRunDeviceAction(target));
  await act(() => result.current.run('dim', {}, false));
  expect(toastError).toHaveBeenCalledWith({ title: 'actions.failed', description: 'Level is missing' });
});
