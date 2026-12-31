import { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, vi } from 'vitest';
import type { SetupView } from '../../../shared/setup';
import type { WagoController } from '../api/client';

/**
 * The WAGO API as the controller pages use it. A test file mocks the client with it:
 * `vi.mock('../api/client', async () => (await import('./wagoController.test-fixture')).wagoApi)`.
 */
export const wagoApi = {
  listControllers: vi.fn(),
  listSetups: vi.fn(),
  getRuntimeUpdateStatus: vi.fn(),
  getRootRecoveryPassword: vi.fn(),
  getNetworkChangeStatus: vi.fn(),
  retryManagedAccess: vi.fn(),
  retryRuntimeUpdate: vi.fn(),
  removeController: vi.fn(),
  getControllerRemoval: vi.fn().mockResolvedValue({ manualRevocationRequired: false, credentials: [] }),
  listMqttServers: vi.fn().mockResolvedValue([]),
};

export const setup = { id: 7, controllerId: 1, state: 'failed' } as SetupView;
export const controller = {
  id: 1,
  hardwareId: 'fixture',
  name: 'Fixture',
  trustState: 'claimed',
  connectivity: 'online',
  runtimeVersion: '0.1.0',
} as WagoController;
export function resetWagoApi(api = wagoApi) {
  api.listSetups.mockResolvedValue([]);
  api.getNetworkChangeStatus.mockResolvedValue({
    available: false,
    targetHost: null,
    mqttServerId: null,
    operation: null,
    pendingCredentialRetirements: 0,
  });
  api.getRuntimeUpdateStatus.mockResolvedValue({
    management: 'reenrol_required',
    sessionId: null,
    update: null,
    physicalQualification: 'unverified',
  });
}

export const createQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The reveal asks first; asking alone discloses nothing. */
export async function revealPassword(api = wagoApi) {
  const requests = api.getRootRecoveryPassword.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Reveal root password (audited)' }));
  const confirmation = await screen.findByRole('alertdialog', { name: 'Reveal the root password?' });
  expect(api.getRootRecoveryPassword).toHaveBeenCalledTimes(requests);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Reveal root password (audited)' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
}
