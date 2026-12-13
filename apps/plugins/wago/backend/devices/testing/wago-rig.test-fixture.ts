import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import type { WagoConfigurationSnapshot } from '../../configuration/model';
import { WagoService } from '../../controllers/service';
import { WagoDiagnosticsService } from '../../diagnostics/service';
import { hostDataWithFlows } from '../../persistence.test-utils';
import { controllerRow, revisionRow } from '../../rows.test-utils';
import { spyOnWagoStorage } from '../../storage-spy.test-utils';
import { createWagoTestStorage } from '../../storage/testing';
import { WagoControllersDirectory } from '../controllers-directory';
import { WagoDeviceProvider } from '../device-provider.service';
import { WagoLiveState } from '../live/live-state.service';
import { FakeBroker } from './fake-broker.test-fixture';
import { FakeController, HARDWARE_ID, MQTT_SERVER, type FakeChannel } from './fake-controller.test-fixture';

const FAST_RUNTIME = '["claim","heartbeat","configuration-v1","heartbeat-10s-v1","last-will-v1"]';

export interface WagoRigOptions {
  channels?: readonly FakeChannel[];
  capabilities?: string;
  licensed?: boolean;
  nodes?: PluginFlowNodeReference[];
}

/** The plugin's device services with their real collaborators, and one claimed controller behind a fake broker. */
export async function createWagoRig({
  channels = [{ id: 'door', capabilities: ['output'] }],
  capabilities = FAST_RUNTIME,
  licensed = true,
  nodes = [],
}: WagoRigOptions = {}) {
  const storage = createWagoTestStorage();
  const { tables } = storage;
  await tables.settings.insert({ id: 1, defaultMqttServerId: MQTT_SERVER, operationalPrefix: 'attraccess/wago' });
  await tables.controllers.insert(
    controllerRow({
      id: 1,
      hardwareId: HARDWARE_ID,
      name: 'Workshop',
      trustState: 'claimed',
      mqttServerId: MQTT_SERVER,
      capabilities,
    }),
  );
  const broker = new FakeBroker();
  const controller = new FakeController(broker);
  /** The controller runs these channels now; `apply([])` runs none, `apply(null)` has no configuration. */
  const apply = async (next: readonly FakeChannel[] | null, changes: Record<string, unknown> = {}) => {
    await tables.configurationRevisions.delete({ controllerId: 1 });
    if (!next) return;
    const { snapshot, ...row } = changes as { snapshot?: Partial<WagoConfigurationSnapshot> };
    await tables.configurationRevisions.insert(
      revisionRow({
        controllerId: 1,
        revision: 1,
        contentHash: 'hash',
        state: 'applied',
        snapshot: JSON.stringify({ version: 1, physicalPoints: [], logicalChannels: next, ...snapshot }),
        ...row,
      }),
    );
  };
  await apply(channels);

  const registration = { changed: jest.fn(), setReady: jest.fn(), unregister: jest.fn() };
  const register = jest.fn(() => registration);
  const findNodes = jest.fn(async (): Promise<PluginFlowNodeReference[]> => nodes);
  const spy = spyOnWagoStorage(storage);
  const context = {
    ...spy.context,
    hostData: hostDataWithFlows(findNodes),
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
    license: { hasModule: jest.fn(async () => licensed) },
    devices: { register },
    mqtt: broker.mqtt,
    getMqttCredentialProvisioning: () => ({ revoke: jest.fn().mockResolvedValue(undefined) }),
  } as unknown as PluginContext;
  const wago = new WagoService(context);
  const live = new WagoLiveState(context, wago);
  const diagnostics = new WagoDiagnosticsService(context, wago);
  const directory = new WagoControllersDirectory(context, wago, live, diagnostics);
  const provider = new WagoDeviceProvider(context, wago, live, directory);

  return {
    ...{ apply, broker, context, controller, directory, diagnostics, findNodes, live, provider, register },
    ...{ registration, spy: spy.spied, tables, wago },
    async start() {
      await controller.listen();
      await wago.onApplicationBootstrap();
      await live.onModuleInit();
      await provider.onModuleInit();
    },
    stop() {
      provider.onModuleDestroy();
      live.onModuleDestroy();
      wago.onModuleDestroy();
    },
  };
}

export type WagoRig = Awaited<ReturnType<typeof createWagoRig>>;
