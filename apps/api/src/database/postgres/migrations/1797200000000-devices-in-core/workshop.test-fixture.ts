// Runs flows for real: the engine, the device services and the providers as the API wires them, against an MQTT broker,
// an HTTP device and a PC that remember what reached them.
import {
  HttpDeviceDefinitionSchema,
  MqttDeviceDefinitionSchema,
  type FlowNodeRecord,
} from '@attraccess/application-models';
import { CompanionRig } from '../../../../companion/devices/companion-rig.test-fixture';
import {
  BROKER,
  CustomDeviceRig,
  FakeHttpDevice,
} from '../../../../devices/custom/testing/custom-device-rig.test-fixture';
import { DeviceTriggerService } from '../../../../devices/flow/device-trigger.service';
import { DeviceFlowRig, eventually, quiet } from '../../../../devices/testing/device-flow-rig.test-fixture';
import {
  createFakeFlowTriggerStore,
  type FakeFlowEdge,
  type FakeFlowNode,
} from '../../../../resources/flows/execution/fixtures/fake-flow-trigger-store.test-fixture';
import { ResourceFlowsExecutorService } from '../../../../resources/flows/execution/resource-flows-executor.service';
import { FlowLogRecorderService } from '../../../../resources/flows/logs/flow-log-recorder.service';
import { reshape, type DeviceKind, type Json } from '../1797600000000-http-and-mqtt-device-tables/reshape';
import { convertFlows } from './convert-flows';
import type { Data, Flow } from './flows';
import { noFlowEditLeases } from '../../../../resources/flows/edit-session/no-edit-mode.test-fixture';

export { BROKER, eventually, quiet };

export class Workshop {
  readonly custom = new CustomDeviceRig();
  readonly http = new FakeHttpDevice();
  readonly rig = new DeviceFlowRig();
  /** What was written to variables: the data a later node saw. */
  readonly said: Data = {};
  /** What was reported about the health of resources. */
  readonly health: Data[] = [];
  private triggers!: DeviceTriggerService;
  private executor!: ResourceFlowsExecutorService;
  private nodes: FakeFlowNode[] = [];

  private constructor(
    readonly companion: CompanionRig,
    readonly pc: number,
  ) {}

  static async open(): Promise<Workshop> {
    const { rig, id } = await CompanionRig.create();
    const workshop = new Workshop(rig, id);
    await workshop.http.start();
    return workshop;
  }

  get broker() {
    return this.custom.broker;
  }

  /** Converts the flows and starts everything that listens. `stops`: the IDs of flows that cannot be converted. */
  async install(flows: Flow[], stops: number[] = []): Promise<void> {
    const conversion = convertFlows({
      flows,
      resourceNames: new Map([[1, 'Laser']]),
      servers: new Set([BROKER]),
      pcs: new Set([this.pc]),
    });
    const converted = conversion.flows.filter(({ old }) => !stops.includes(old.id));
    expect(converted.flatMap(({ problems }) => problems)).toEqual([]);
    expect(conversion.flows.filter(({ problems }) => problems.length > 0).map(({ old }) => old.id)).toEqual(stops);
    // As the update to HTTP and MQTT devices leaves them: the rows of this migration, each in the shape of its kind.
    const kinds = new Map<string, DeviceKind>();
    for (const device of conversion.devices((text) => this.custom.encryption.encrypt(text))) {
      const { kind, definition: shaped } = reshape(device.definition as unknown as Json);
      // The update to devices wrote a type and a model; the migration after it takes both out again.
      const definition = Object.fromEntries(
        Object.entries(shaped as Record<string, unknown>).filter(([key]) => key !== 'type' && key !== 'model'),
      );
      kinds.set(device.id, kind);
      // Parsed with the schema of its kind, so a row the API could not read fails here.
      if (kind === 'http') {
        await this.custom.httpStore.create(device.id, {
          name: device.name,
          definition: HttpDeviceDefinitionSchema.parse(definition),
        });
      } else {
        await this.custom.mqttStore.create(device.id, {
          name: device.name,
          definition: MqttDeviceDefinitionSchema.parse(definition),
        });
      }
    }
    this.rig.offer('http', this.custom.http);
    this.rig.offer('mqtt', this.custom.mqtt);
    this.rig.offer('companion', this.companion.provider);

    const used = converted.map(({ old, nodes }) => ({
      ...old,
      nodes: nodes.map((node) =>
        node.data.provider === 'custom'
          ? { ...node, data: { ...node.data, provider: kinds.get(String(node.data.deviceId)) } }
          : node,
      ),
    }));
    this.nodes = used.flatMap(({ id: flowId, resourceId, nodes }) =>
      nodes.map((node) => ({ ...node, flowId, resourceId, position: { x: 0, y: 0 } }) as unknown as FakeFlowNode),
    );
    const edgesBySourceAndHandle: Record<string, FakeFlowEdge[]> = {};
    for (const { id: flowId, edges } of used) {
      for (const edge of edges) {
        const key = `${edge.source}|${edge.sourceHandle ?? ''}`;
        (edgesBySourceAndHandle[key] ??= []).push({ ...edge, flowId });
      }
    }
    const store = createFakeFlowTriggerStore({
      initialNodes: this.nodes,
      nodesById: Object.fromEntries(this.nodes.map((node) => [node.id, node])),
      edgesBySourceAndHandle,
    });
    this.executor = new ResourceFlowsExecutorService(
      store,
      new FlowLogRecorderService(),
      {} as never,
      {} as never,
      {
        reportHealth: async (report: Data) => void this.health.push(report),
      } as never,
      {
        getAll: async () => ({ flow: {}, resource: {}, global: {} }),
        getMany: async () => ({}),
        set: async (_scope: string, _owner: object, key: string, value: unknown) => void (this.said[key] = value),
      } as never,
      { time: (_name: string, work: () => unknown) => work() } as never,
      {
        timeFlow: (_name: string, work: () => unknown) => work(),
        timeNode: (_name: string, work: () => unknown) => work(),
      } as never,
      {} as never,
      this.rig as never,
      noFlowEditLeases(),
    );
    this.executor.attachMetering({} as never);
    this.triggers = new DeviceTriggerService(
      store,
      { startFlow: (node, result) => this.executor.startFlow(node, result) } as never,
      this.rig.watch,
      this.rig.evaluator,
    );
    this.triggers.onApplicationBootstrap();
    await this.triggers.refresh();
    await quiet();
  }

  /** Starts a run at a node with the data its trigger brings. */
  async start(nodeId: string, payload: Data = {}, options: object = {}): Promise<void> {
    const node = this.nodes.find(({ id }) => id === nodeId);
    await this.executor.startFlow(node as FlowNodeRecord, { payload }, undefined, new Map(), {
      triggeringResourceId: 1,
      ...options,
    });
  }

  get published() {
    return this.broker.published.map(({ serverId, topic, payload, options }) => {
      const { qos, retain } = (options ?? {}) as { qos?: number; retain?: boolean };
      return { serverId, topic, payload, qos: qos ?? 0, retain: retain ?? false };
    });
  }

  async close(): Promise<void> {
    this.triggers?.onModuleDestroy();
    await this.rig.stop();
    this.custom.stop();
    await this.http.stop();
  }
}
