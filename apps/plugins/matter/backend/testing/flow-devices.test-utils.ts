// Devices for the flow node specs: a plug that measures power and energy, a bridged contact and a door lock, with the
// stream messages they send.
import type { DeviceEventPayload, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import type { SidecarEndpoint } from '../devices/live.service';
import { endpoint, FABRIC_ID, health, node, type MatterHarness } from './matter-harness.test-utils';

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
