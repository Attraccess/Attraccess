// Devices for the device provider specs: a plug that measures power and energy, a bridged contact and a door lock, with the
// stream messages they send.
import type { DeviceEventPayload, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import type {
  DeviceActionRequest,
  DeviceActionResult,
  DeviceDescription,
  DeviceEventOccurrence,
  DeviceHealth,
  DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { SidecarEndpoint } from '../devices/live.service';
import { endpoint, FABRIC_ID, health, node, waitFor, type MatterHarness } from './matter-harness.test-utils';

export const CLUSTERS = {
  onOff: 0x0006,
  basic: 0x0028,
  bridged: 0x0039,
  contact: 0x0045,
  power: 0x0090,
  energy: 0x0091,
  lock: 0x0101,
};
export const ACTIVE_POWER = 0x0008;
export const ENERGY_IMPORTED = 0x0001;

const server = (clusterId: number, attributeIds: number[], featureMap = 0) => ({
  clusterId,
  role: 'server' as const,
  revision: 1,
  featureMap,
  attributeIds,
  acceptedCommandIds: [],
});

export const part = (
  endpointId: number,
  clusters: SidecarEndpoint['clusters'],
  extra: Partial<SidecarEndpoint> = {},
): SidecarEndpoint => endpoint(endpointId, [], { deviceTypes: [], clusters, ...extra });

const root = () => part(0, [server(CLUSTERS.basic, [0x11])]);

/** On/Off, power and imported cumulative energy on one part. */
export const meterPlug = (nodeId = '12') =>
  node(nodeId, {
    nodeLabel: 'Plug workshop',
    endpoints: [
      root(),
      part(1, [
        server(CLUSTERS.onOff, [0]),
        server(CLUSTERS.power, [ACTIVE_POWER]),
        server(CLUSTERS.energy, [ENERGY_IMPORTED], 0b0101),
      ]),
    ],
  });

export const bridge = (nodeId = '20') =>
  node(nodeId, {
    nodeLabel: 'Bridge',
    endpoints: [
      root(),
      ...[3, 4].map((endpointId) =>
        part(endpointId, [server(CLUSTERS.bridged, [0x11]), server(CLUSTERS.contact, [0])], {
          label: endpointId === 3 ? 'Window' : null,
          bridged: {
            uniqueId: `B-${endpointId}`,
            nodeLabel: endpointId === 3 ? 'Window' : 'Gate',
            vendorName: null,
            productName: null,
            serialNumber: null,
            reachable: true,
          },
        }),
      ),
    ],
  });

export const doorLock = (nodeId = '30') =>
  node(nodeId, { nodeLabel: 'Front door', endpoints: [root(), part(1, [server(CLUSTERS.lock, [0, 1, 2, 3], 0x20)])] });

type Extra = Partial<DeviceStatePayload>;
const later = () => new Date(Date.now() + 5).toISOString();

/** What the sidecar streams for these devices; each call resolves once the plugin applied it. */
export function streamOf(h: MatterHarness) {
  let eventNumber = 100;
  const settle = async () => {
    await h.ingestion.idle();
    await new Promise((resolve) => setImmediate(resolve));
  };
  const state = async (
    nodeId: string,
    endpointId: number,
    clusterId: number,
    attributeId: number,
    value: unknown,
    extra: Extra = {},
  ) => {
    h.fake.emit('device.state', {
      fabricId: FABRIC_ID,
      nodeId,
      endpointId,
      clusterId,
      attributeId,
      value,
      observedAt: later(),
      source: 'subscription_report',
      ...extra,
    });
    await settle();
  };
  return {
    settle,
    state,
    /** Active power of the plug, in watts. */
    watts: (value: number | null, extra?: Extra) =>
      state('12', 1, CLUSTERS.power, ACTIVE_POWER, value === null ? null : value * 1000, extra),
    async health(nodeId: string, state: NodeHealth['state'], extra: Partial<NodeHealth> = {}) {
      const report = health(nodeId, { state, changedAt: later(), stateSince: later(), ...extra });
      h.fake.health.set(nodeId, report);
      h.fake.emit('subscription.report', report);
      await settle();
    },
    async lockEvent(eventId: number, data: Record<string, unknown>, extra: Partial<DeviceEventPayload> = {}) {
      eventNumber += 1;
      const payload = {
        fabricId: FABRIC_ID,
        nodeId: '30',
        endpointId: 1,
        clusterId: CLUSTERS.lock,
        eventId,
        eventNumber: String(eventNumber),
        priority: 'critical',
        deviceTimestamp: null,
        systemTimestampMs: 1,
        receivedAt: later(),
        data,
        source: 'subscription',
        ...extra,
      };
      h.fake.emit('device.event', payload);
      await settle();
      return payload;
    },
  };
}

type Said =
  | { kind: 'snapshot'; device: DeviceDescription; readings: readonly DeviceStateReading[]; settling: boolean }
  | { kind: 'readings'; readings: readonly DeviceStateReading[]; live: boolean }
  | { kind: 'health'; health: DeviceHealth }
  | { kind: 'event'; event: DeviceEventOccurrence }
  | { kind: 'device'; device: DeviceDescription | null }
  | { kind: 'interrupted'; reason: string }
  | { kind: 'settled' };

/** Observes a device like Attraccess does, and keeps everything the provider says about it. */
export function observe(h: MatterHarness, deviceId: string) {
  const said: Said[] = [];
  const observation = h.provider.observe(deviceId, {
    snapshot: (device, readings, options) =>
      said.push({ kind: 'snapshot', device, readings, settling: options?.settling === true }),
    settled: () => said.push({ kind: 'settled' }),
    readings: (readings, { live }) => said.push({ kind: 'readings', readings, live }),
    health: (health) => said.push({ kind: 'health', health }),
    event: (event) => said.push({ kind: 'event', event }),
    device: (device) => said.push({ kind: 'device', device }),
    interrupted: (reason) => said.push({ kind: 'interrupted', reason }),
  });
  const of = <K extends Said['kind']>(kind: K) =>
    said.filter((entry): entry is Extract<Said, { kind: K }> => entry.kind === kind);
  return {
    said,
    of,
    kinds: () => said.map(({ kind }) => kind),
    release: () => observation.release(),
    settled: (times = 1) => waitFor(() => of('settled').length >= times),
    /**
     * What was said about one state: its value, or why there is none, and whether it was seen changing. Left out is what
     * only repeats a value that was found.
     */
    changes: (part: string, state: string) => {
      const changes: [unknown, 'snapshot' | 'live' | 'found'][] = [];
      for (const entry of said) {
        if (entry.kind !== 'readings' && entry.kind !== 'snapshot') continue;
        const found = entry.readings.find((reading) => reading.part === part && reading.state === state);
        if (!found) continue;
        const value = found.reading.value ?? found.reading.reason;
        const how = entry.kind === 'snapshot' ? 'snapshot' : entry.live ? 'live' : 'found';
        if (how !== 'found' || changes.at(-1)?.[0] !== value) changes.push([value, how]);
      }
      return changes;
    },
  };
}

/** Runs an action like a control node does. */
export const act = (
  h: MatterHarness,
  deviceId: string,
  part: string,
  action: string,
  request: Partial<DeviceActionRequest> = {},
): Promise<DeviceActionResult> =>
  h.provider.execute({
    deviceId,
    part,
    action,
    arguments: {},
    origin: 'flow',
    executionId: randomUUID(),
    correlationId: randomUUID(),
    flow: { runId: 'aB3-x_Y-9zQ', nodeId: 'node-1' },
    ...request,
  });
