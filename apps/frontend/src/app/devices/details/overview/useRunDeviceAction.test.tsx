import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRunDeviceAction } from './useRunDeviceAction';

const mutateAsync = vi.fn();
vi.mock('@attraccess/react-query-client', () => ({ useDevicesRunAction: () => ({ mutateAsync }) }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: vi.fn() }) }));
vi.mock('../../../../utils/apiError', () => ({ getApiErrorMessage: () => 'x' }));
vi.mock('./useOverviewTranslations', () => ({ useOverviewTranslations: () => ({ t: (key: string) => key }) }));

afterEach(() => {
  cleanup();
  mutateAsync.mockReset();
});

it('runs an action once when it is pressed twice before the first run is over', async () => {
  let finish: (value: unknown) => void = () => undefined;
  mutateAsync.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { result } = renderHook(() => useRunDeviceAction({ provider: 'custom', deviceId: 'a', part: 'main' }));
  await act(async () => {
    void result.current.run('unlock', {}, true);
    void result.current.run('unlock', {}, true);
    finish({ outcome: 'confirmed', reason: null, durationMs: 1 });
  });
  expect(mutateAsync).toHaveBeenCalledTimes(1);
  await act(async () => {
    mutateAsync.mockResolvedValue({ outcome: 'confirmed', reason: null, durationMs: 1 });
    await result.current.run('unlock', {}, true);
  });
  expect(mutateAsync).toHaveBeenCalledTimes(2);
});
