// The device services as the API wires them, with the flows around them replaced: nodes are a list, and a started flow
// is remembered instead of run. Used with the fake provider and, through the shared semantics, with real ones.
import { ResourceFlowNodeType, type FlowNodeRecord } from '@attraccess/application-models';
import type { DeviceProvider, DeviceProviderRegistration } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { projectAdministrationAuditEvent, type AdministrationAuditInput } from '../../audit/policies/administration';
import type { AuditRecorder } from '../../audit/recorder/audit-event';
import type { SavedDeviceNode } from '../directory/device-flow-lookup.port';
import type { DeviceEvaluationLease, DeviceEvaluationLock } from '../device-evaluation-lock.port';
import { DesiredStateLedger } from '../desired-state/desired-state-ledger.service';
import { DeviceRestoreService } from '../desired-state/device-restore.service';
import { DeviceRecoveryService } from '../desired-state/device-recovery.service';
import { DeviceTurnsService } from '../desired-state/device-turns.service';
import { DeviceEvaluatorService } from '../device-evaluator.service';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceControlService } from '../flow/device-control.service';
import { DeviceNodeSchemaService } from '../flow/device-node-schema.service';
import { DeviceReadService } from '../flow/device-read.service';
import { DeviceTriggerService } from '../flow/device-trigger.service';
import { DeviceWaitService } from '../flow/device-wait.service';
import { testPictures } from '../pictures/device-picture.test-fixture';
import type { Config } from '../model/node-config';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { InMemoryDesiredStateStore, InMemoryTurnLock } from './desired-state-store.test-fixture';

/** One lock per provider for every rig that shares it, as the database gives it to several API instances. */
export class InMemoryEvaluationLock implements DeviceEvaluationLock {
  readonly holders = new Map<string, { lost: () => void }>();

  async tryAcquire(provider: string, onLost: () => void): Promise<DeviceEvaluationLease | null> {
    if (this.holders.has(provider)) return null;
    const holder = { lost: onLost };
    this.holders.set(provider, holder);
    return {
      release: async () => {
        if (this.holders.get(provider) === holder) this.holders.delete(provider);
      },
    };
  }

  /** The connection that holds the lock drops. */
  lose(provider: string): void {
    const holder = this.holders.get(provider);
    this.holders.delete(provider);
    holder?.lost();
  }
}

export type StartedFlow = { nodeId: string; result: Record<string, unknown> };

/** Waits until a check no longer throws; providers answer on their own time. */
export async function eventually<T>(check: () => T | Promise<T>, limitMs = 4_000): Promise<T> {
  const deadline = Date.now() + limitMs;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

/** Lets everything that is already on its way arrive. */
export const quiet = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

export class DeviceFlowRig {
  readonly registry = new DeviceProviderRegistry();
  readonly watch = new DeviceWatchService(this.registry);
  readonly evaluator: DeviceEvaluatorService;
  readonly reads = new DeviceReadService(this.registry, this.watch);
  readonly waits = new DeviceWaitService(this.registry, this.watch);
  readonly turns: DeviceTurnsService;
  readonly ledger: DesiredStateLedger;
  readonly controls: DeviceControlService;
  readonly recovery: DeviceRecoveryService;
  /** What the audit log got. */
  readonly audited: Parameters<AuditRecorder['record']>[0][] = [];
  readonly schemas = new DeviceNodeSchemaService(this.registry, testPictures(this.registry).service);
  readonly triggers: DeviceTriggerService;
  readonly nodes: FlowNodeRecord[] = [];
  readonly started: StartedFlow[] = [];
  /** The flows that are switched off, by ID; every node is in flow 1. */
  readonly switchedOff = new Set<number>();
  /** The flows that are paused while somebody edits them. */
  readonly paused = new Set<number>();
  /** What a started flow does; nothing by default. */
  run: (start: StartedFlow) => Promise<unknown> = async () => undefined;

  constructor(
    readonly lock: DeviceEvaluationLock = new InMemoryEvaluationLock(),
    readonly states = new InMemoryDesiredStateStore(),
    turnLock = new InMemoryTurnLock(),
  ) {
    this.turns = new DeviceTurnsService(turnLock);
    this.ledger = new DesiredStateLedger(states, this.turns);
    this.controls = new DeviceControlService(this.registry, this.ledger);
    this.evaluator = new DeviceEvaluatorService(this.registry, lock);
    this.triggers = new DeviceTriggerService(
      {
        findTriggerNodes: async (type) => this.nodes.filter((node) => node.type === type).map((node) => ({ ...node })),
        findTriggerNode: async (id) => this.nodes.find((node) => node.id === id) ?? null,
      },
      {
        startFlow: async (node, { payload }) => {
          const start = { nodeId: node.id, result: Object.values(payload)[0] as Record<string, unknown> };
          this.started.push(start);
          return this.run(start);
        },
      },
      this.watch,
      this.evaluator,
    );
    const restores = new DeviceRestoreService(
      states,
      this.turns,
      this.registry,
      this.watch,
      this.evaluator,
      this.reads,
      this.controls,
      { findDeviceNodes: async (query) => this.savedNodes(query) },
      {
        // Only what the policy lets into the log.
        record: async (event) => {
          const { action, actor, subject, outcome, details } = event;
          const told = {
            action,
            outcome,
            details,
            actorId: actor.id,
            subjectType: subject.type,
            subjectId: subject.id,
          };
          if (projectAdministrationAuditEvent(told as AdministrationAuditInput)) this.audited.push(event);
        },
      } as unknown as AuditRecorder,
    );
    this.recovery = new DeviceRecoveryService(states, this.ledger, this.watch, this.evaluator, restores);
  }

  private savedNodes({ provider, deviceId }: { provider?: string; deviceId?: string }): SavedDeviceNode[] {
    return this.nodes
      .filter(({ data }) => (provider ?? data.provider) === data.provider)
      .filter(({ data }) => (deviceId ?? data.deviceId) === data.deviceId)
      .map(({ id, type, data, flowId }) => ({
        id,
        type,
        data,
        flow: {
          id: flowId,
          name: 'Flow',
          enabled: !this.switchedOff.has(flowId),
          stopped: this.paused.has(flowId),
          scope: 'resource',
          resourceId: 1,
          resourceName: 'Laser',
        } as SavedDeviceNode['flow'],
      }));
  }

  /** Registers a provider that is ready at once. */
  offer(key: string, provider: DeviceProvider): DeviceProviderRegistration {
    const registration = this.registry.register(key, provider);
    registration.setReady(true);
    return registration;
  }

  addNode(type: ResourceFlowNodeType, data: Config, id: string = randomUUID()): string {
    this.nodes.push({
      id,
      type,
      data,
      resourceId: 1,
      flowId: 1,
      position: { x: 0, y: 0 },
    } as unknown as FlowNodeRecord);
    return id;
  }

  async start(): Promise<void> {
    this.triggers.onApplicationBootstrap();
    await this.triggers.refresh();
    await quiet();
  }

  /** What saving a flow does. */
  async save(): Promise<void> {
    await this.triggers.refresh();
    await quiet();
  }

  startsOf(nodeId: string): Record<string, unknown>[] {
    return this.started.filter((start) => start.nodeId === nodeId).map(({ result }) => result);
  }

  async stop(): Promise<void> {
    this.triggers.onModuleDestroy();
    this.recovery.onModuleDestroy();
    this.waits.onModuleDestroy();
    await this.evaluator.onModuleDestroy();
    this.watch.onModuleDestroy();
  }
}
