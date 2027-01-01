import { QueryClient } from '@tanstack/react-query';
import { vi } from 'vitest';
import type { ControllerManagement, ControllerSoftware } from '../../../shared/management';
import type { SetupView } from '../../../shared/setup';
import type { WagoController } from '../api/client';

/**
 * The WAGO API as the controller card uses it. A test file mocks the client with it:
 * `vi.mock('../api/client', async () => (await import('./wagoController.test-fixture')).wagoApi)`.
 */
export const wagoApi = {
  listControllers: vi.fn(),
  listSetups: vi.fn(),
  listMqttServers: vi.fn(),
  getControllerManagement: vi.fn(),
  retryControllerSoftware: vi.fn(),
  changeControllerConnection: vi.fn(),
  getRootPassword: vi.fn(),
  removeController: vi.fn(),
};

export const setup = { id: 7, controllerId: 1, state: 'failed' } as SetupView;

export const controller = {
  id: 1,
  hardwareId: 'fixture',
  name: 'Fixture',
  trustState: 'claimed',
  connectivity: 'online',
  runtimeVersion: '0.4.7',
  controllerModel: '751-9301',
  compatibilityError: null,
} as WagoController;

export const software: ControllerSoftware = {
  running: '0.4.7',
  desired: '0.4.7',
  state: 'current',
  from: null,
  to: null,
  failure: null,
};

export const management: ControllerManagement = {
  access: 'ready',
  address: '192.168.178.128',
  mqttServerId: 1,
  firmware: '31',
  model: '751-9301',
  software,
  connection: { state: 'idle', failure: null, leftoverLogins: [] },
};

export function resetWagoApi() {
  wagoApi.listSetups.mockResolvedValue([]);
  wagoApi.listMqttServers.mockResolvedValue([
    { id: 1, name: 'Workshop MQTT' },
    { id: 2, name: 'New MQTT' },
  ]);
  wagoApi.getControllerManagement.mockResolvedValue(management);
  wagoApi.retryControllerSoftware.mockResolvedValue(undefined);
  wagoApi.changeControllerConnection.mockResolvedValue(undefined);
  wagoApi.removeController.mockResolvedValue({ leftoverLogins: [] });
}

export const createQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
