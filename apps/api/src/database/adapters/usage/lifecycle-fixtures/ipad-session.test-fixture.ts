// A machine whose flows unlock an iPad when a session starts and lock it when one stops: the real flows, device nodes,
// session changes and Companion services on a real database. Only the app on the iPad is simulated.
import { CompanionDevice, ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { CompanionDeviceManagementService } from '../../../../companion/companion-device-management.service';
import { CompanionGatewayService } from '../../../../companion/companion-gateway.service';
import { CompanionEventType, type CompanionSocket } from '../../../../companion/companion.types';
import { CompanionDeviceProvider } from '../../../../companion/devices/companion-device.provider';
import { CompanionIpadLocks } from '../../../../companion/ipad-locks.service';
import { DesiredStateLedger } from '../../../../devices/desired-state/desired-state-ledger.service';
import { DeviceTurnsService } from '../../../../devices/desired-state/device-turns.service';
import { DeviceControlService } from '../../../../devices/flow/device-control.service';
import { DeviceProviderRegistry } from '../../../../devices/provider-registry.service';
import {
  InMemoryDesiredStateStore,
  InMemoryTurnLock,
} from '../../../../devices/testing/desired-state-store.test-fixture';
import { ResourceFlowsExecutorService } from '../../../../resources/flows/execution/resource-flows-executor.service';
import { FlowLogRecorderService } from '../../../../resources/flows/logs/flow-log-recorder.service';
import {
  ResourceUsageLifecycleAbortedEvent,
  ResourceUsageSessionEndedEvent,
} from '../../../../resources/usage/events/resource-usage.events';
import { IpadStopLocks } from '../../../../resources/usage/sessions/ipad-stop-locks';
import { seedResourceFlow } from '../../../../test-utils/resource-flow.test-fixture';
import { TypeOrmCompanionDeviceStore } from '../../companion/typeorm-companion-device.store';
import { TypeOrmFlowEditLeaseStore } from '../../flows/typeorm-flow-edit-lease.store';
import { TypeOrmFlowGraphStore } from '../../flows/typeorm-flow-graph.store';
import { TypeOrmFlowTriggerStore } from '../../flows/typeorm-flow-trigger.store';
import { unitOfWorkFor } from '../../shared-unit-of-work';
import { registerFailedSessionEndFixture } from './failed-session-end.test-fixture';

/** What `CompanionIpadLocks` listens to; `ipad-locks.service.spec.ts` checks that it does. */
const SYNCED_AFTER = [ResourceUsageLifecycleAbortedEvent.EVENT_NAME, ResourceUsageSessionEndedEvent.EVENT_NAME];

/** `silent`: the connection is open, but nobody answers, as when the app is in the background. */
export type IpadApp = 'works' | 'silent' | 'not-permitted';

export function registerIpadSessionFixture() {
  /** What the app and the server do without anybody waiting for it. */
  const running = new Set<Promise<void>>();
  const inBackground = (work: Promise<void>) => {
    running.add(work);
    void work.then(
      () => running.delete(work),
      () => undefined,
    );
  };
  // Registered first, so that it runs before the database closes: a query left behind fails a later spec file.
  afterEach(async () => {
    provider?.onModuleDestroy();
    provider = undefined;
    try {
      while (running.size) await Promise.all(running);
    } finally {
      running.clear();
    }
  });

  const session = registerFailedSessionEndFixture();
  const { scope } = session;
  let gateway: CompanionGatewayService;
  let ipads: CompanionIpadLocks;
  let store: TypeOrmCompanionDeviceStore;
  let provider: CompanionDeviceProvider | undefined;
  let deviceId: number;
  let sockets = 0;

  /** What the server makes of its database, also after a restart. */
  const startServer = () => {
    provider?.onModuleDestroy();
    for (const event of SYNCED_AFTER) scope.events.removeAllListeners(event);
    store = new TypeOrmCompanionDeviceStore(
      scope.source.getRepository(CompanionDevice),
      scope.source.getRepository(ResourceFlowNode),
    );
    gateway = new CompanionGatewayService(store);
    ipads = new CompanionIpadLocks(store, gateway);
    const registry = new DeviceProviderRegistry();
    const ledger = new DesiredStateLedger(
      new InMemoryDesiredStateStore(),
      new DeviceTurnsService(new InMemoryTurnLock()),
    );
    const management = new CompanionDeviceManagementService(store, gateway);
    provider = new CompanionDeviceProvider(store, gateway, registry, management, ipads);
    provider.onModuleInit();
    for (const event of SYNCED_AFTER) scope.events.on(event, () => inBackground(ipads.syncAll()));
    const unitOfWork = unitOfWorkFor(scope.source);
    const untimed = (_name: string, work: () => unknown) => work();
    const flows = new ResourceFlowsExecutorService(
      new TypeOrmFlowTriggerStore(scope.source, new TypeOrmFlowEditLeaseStore(scope.source)),
      new FlowLogRecorderService(),
      {} as never,
      unitOfWork,
      {} as never,
      { getAll: async () => ({ flow: {}, resource: {}, global: {} }), getMany: async () => ({}) } as never,
      { time: untimed } as never,
      { timeFlow: untimed, timeNode: untimed } as never,
      {} as never,
      { controls: new DeviceControlService(registry, ledger) } as never,
      new TypeOrmFlowEditLeaseStore(scope.source),
    );
    scope.flow.runFlow.mockImplementation((...args: Parameters<typeof flows.runFlow>) => flows.runFlow(...args));
    const graph = new TypeOrmFlowGraphStore(scope.source, unitOfWork, { record: jest.fn() } as never);
    const stopLocks = new IpadStopLocks(graph, store);
    session.ipadLocks.find.mockImplementation((resourceId: number) => stopLocks.find(resourceId));
    session.ipadLocks.lockUnreached.mockImplementation((...args: Parameters<typeof stopLocks.lockUnreached>) =>
      stopLocks.lockUnreached(...args),
    );
  };

  const control = (provider: string, id: string, action: string, onFailure?: string) => ({
    provider,
    deviceId: id,
    parts: ['main'],
    action,
    label: 'device',
    ...(onFailure ? { failureBehavior: onFailure } : {}),
  });

  beforeEach(async () => {
    startServer();
    deviceId = (await store.registerDevice({ name: 'Laser iPad', tokenHash: 'hash', platform: 'ipados' })).id;
    const flowId = await seedResourceFlow(scope.source);
    const node = (id: string, type: ResourceFlowNodeType, data: object = {}) =>
      scope.source.getRepository(ResourceFlowNode).insert({
        id,
        flowId,
        resourceId: 1,
        type,
        position: { x: 0, y: 0 },
        data: data as never,
      });
    const edge = (source: string, target: string) =>
      scope.source
        .getRepository(ResourceFlowEdge)
        .insert({ id: `${source}-${target}`, flowId, resourceId: 1, source, target });
    await node('started', ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED);
    await node('unlock', ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, control('companion', String(deviceId), 'unlock'));
    await node('stopped', ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED);
    await node('lock', ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, control('companion', String(deviceId), 'lock'));
    await edge('started', 'unlock');
    await edge('stopped', 'lock');
  });

  /** Somebody opens the app; `locked` is how the iPad is from then on. */
  async function openApp(behaviour: IpadApp = 'works') {
    const app = { locked: undefined as boolean | undefined, asked: [] as boolean[], close: () => undefined as void };
    const take = (locked: boolean, commandId: string) => {
      app.asked.push(locked);
      if (behaviour === 'silent') return;
      const refused = locked && behaviour === 'not-permitted';
      if (!refused) app.locked = locked;
      const result = refused ? 'refused' : locked ? 'locked' : 'unlocked';
      inBackground(ipads.answered(deviceId, { commandId, result, ...(refused ? { reason: 'not_permitted' } : {}) }));
    };
    const socket = {
      id: `socket-${(sockets += 1)}`,
      deviceId: null,
      platform: 'ipados',
      sendEvent: (type: CompanionEventType, { commandId }: { commandId: string }) =>
        take(type === CompanionEventType.COMPANION_LOCK_PC, commandId),
    } as unknown as CompanionSocket;
    app.close = () => gateway.socketClosed(socket);
    gateway.sockets.set(socket.id, socket);
    await ipads.signIn(socket, deviceId, (state) => state && take(state.locked, state.commandId));
    return app;
  }

  /** Puts another step behind the one that locks or unlocks, one whose device does not exist: it always fails. */
  async function addFailingStepAfter(source: 'lock' | 'unlock' | 'stopped') {
    const { flowId } = await scope.source.getRepository(ResourceFlowNode).findOneByOrFail({ id: source });
    await scope.source.getRepository(ResourceFlowNode).insert({
      id: 'broken',
      flowId,
      resourceId: 1,
      type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
      position: { x: 0, y: 0 },
      data: control('companion', '4711', 'lock') as never,
    });
    await scope.source
      .getRepository(ResourceFlowEdge)
      .insert({ id: 'to-broken', flowId, resourceId: 1, source, target: 'broken' });
  }

  /** Puts the step that always fails between the trigger and the one that locks the iPad. */
  async function addFailingStepBeforeLock() {
    await addFailingStepAfter('stopped');
    const edges = scope.source.getRepository(ResourceFlowEdge);
    await edges.update({ id: 'stopped-lock' }, { source: 'broken' });
  }

  /** A takeover locks the iPad: whoever takes over has to unlock it anew. */
  const lockOnTakeover = () =>
    scope.source
      .getRepository(ResourceFlowNode)
      .update({ id: 'stopped' }, { type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER });

  const setOnFailure = (onFailure: string) =>
    scope.source
      .getRepository(ResourceFlowNode)
      .update({ id: 'lock' }, { data: control('companion', String(deviceId), 'lock', onFailure) as never });

  return {
    ...session,
    openApp,
    addFailingStepAfter,
    addFailingStepBeforeLock,
    lockOnTakeover,
    setOnFailure,
    startServer,
    locked: async () => (await store.findDevice(deviceId))?.locked,
    setLocked: (locked: boolean) => store.setLocked(deviceId, locked),
    removeLockStep: () => scope.source.getRepository(ResourceFlowNode).delete({ id: 'lock' }),
    command: (locked: boolean) => ipads.command(deviceId, locked),
  };
}
