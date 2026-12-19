import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WagoDiagnostics } from '../../../diagnostics-types';
import { OnboardCard } from './controls/Cards';
import { useControllerModel } from './useControllerModel';

const api = vi.hoisted(() => ({ listControllers: vi.fn() }));
vi.mock('../api/client', async (original) => ({
  ...(await original<typeof import('../api/client')>()),
  listControllers: api.listControllers,
}));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  useTranslationState.setState({ language: 'en' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const diagnostics = (controllerModel: string | null) => ({ controllerModel }) as WagoDiagnostics;

it('takes the model from the controller record while diagnostics are still loading', async () => {
  api.listControllers.mockResolvedValue([
    { id: 2, controllerModel: '751-9401' },
    { id: 7, controllerModel: '751-9403' },
  ]);
  const { result } = renderHook(() => useControllerModel(7, undefined), { wrapper });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toBe('751-9403'));
});

it('prefers the controller record over diagnostics and reads a legacy record as null', async () => {
  api.listControllers.mockResolvedValue([{ id: 7, controllerModel: null }]);
  const { result } = renderHook(() => useControllerModel(7, diagnostics('751-9403')), { wrapper });
  await waitFor(() => expect(result.current).toBeNull());
});

it('falls back to diagnostics, and stays unknown when neither has loaded', async () => {
  api.listControllers.mockRejectedValue(new Error('offline'));
  const known = renderHook(() => useControllerModel(7, diagnostics('751-9403')), { wrapper });
  const unknown = renderHook(() => useControllerModel(7, undefined), { wrapper });
  await waitFor(() => expect(client.getQueryState(['wago', 'controllers'])?.status).toBe('error'));
  expect(known.result.current).toBe('751-9403');
  expect(unknown.result.current).toBeUndefined();
});

const onboard = (model: string | null | undefined) =>
  render(
    <OnboardCard
      configuration={{
        snapshot: { version: 1, physicalPoints: [], logicalChannels: [] },
        metadata: { names: {}, presets: [] },
      }}
      live={{ applied: null, busy: false, enabled: false, command: vi.fn() }}
      disabled={false}
      editTerminal={vi.fn()}
      editBus={vi.fn()}
      model={model}
    />,
  );

it('names the variant and its unsupported terminals only once the model is known', () => {
  onboard(undefined);
  expect(screen.queryByText(/WAGO CC100/)).toBeNull();
  expect(screen.queryByRole('region', { name: 'Not supported yet' })).toBeNull();
  cleanup();

  onboard('751-9403');
  expect(screen.getByText(/WAGO CC100 751-9403/)).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Not supported yet' }).textContent).not.toContain('AI1');
});
