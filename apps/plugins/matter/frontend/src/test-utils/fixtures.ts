// Fixtures for the Matter page specs: a connection status, nodes, endpoints and state entries as the REST API returns them.
import type { ConnectionSettings, ConnectionStatus } from '../api';
import type {
  EndpointStateView,
  EndpointView,
  NodeDetailView,
  NodeHealthView,
  NodeListView,
  NodeSummaryView,
  StateEntryView,
} from '../devices/api';
import type { FabricStatus } from '../fabric/api';

export const SUPPORTED = {
  wireVersion: 1,
  attraccess: '^2.0.0',
  plugin: '0.4.0-alpha.0',
  sidecar: '0.4.0-alpha.0',
  matterJs: '0.18.2',
};

export const status = (overrides: Partial<ConnectionStatus> = {}): ConnectionStatus => ({
  state: 'connected',
  reason: null,
  reasonDetail: null,
  since: '2026-11-06T10:00:00.000Z',
  lastError: null,
  nextRetryAt: null,
  sidecar: { sidecar: '0.4.0-alpha.0', matterJs: '0.18.2', wireVersion: 1, build: { version: '0.4.0-alpha.0' } },
  wireVersion: 1,
  capabilities: {
    capabilities: [
      { family: 'inventory', available: true },
      { family: 'fabric', available: true },
    ],
  },
  insecureTransport: false,
  supported: [SUPPORTED],
  ...overrides,
});

export const configuredSettings: ConnectionSettings = {
  url: 'https://matter.example.com',
  credentialConfigured: true,
  credentialUpdatedAt: '2026-11-05T09:00:00.000Z',
  caCertificate: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----',
  updatedAt: '2026-11-05T09:00:00.000Z',
  source: 'settings',
  deploymentTrust: null,
  deploymentProblem: null,
};

export const fabricStatus = (overrides: Partial<FabricStatus> = {}): FabricStatus => ({
  connected: true,
  storage: 'attached',
  fabric: { state: 'initialized', fabricId: '42', rootCertFingerprint: 'ab:cd:ef:01:23:45:67:89:ab:cd:ef' },
  canCreateFabric: false,
  ...overrides,
});

export const emptyFabric = (): FabricStatus =>
  fabricStatus({
    fabric: { state: 'uninitialized', fabricId: null, rootCertFingerprint: null },
    canCreateFabric: true,
  });

export const health = (overrides: Partial<NodeHealthView> = {}): NodeHealthView => ({
  state: 'reachable',
  since: '2026-11-06T09:00:00.000Z',
  reason: 'subscription_established',
  lastContactAt: '2026-11-06T10:00:00.000Z',
  connectionState: 'connected',
  subscriptionActive: true,
  maxIntervalSec: 60,
  intermittent: false,
  icd: null,
  fault: null,
  ...overrides,
});

export const node = (nodeId: string, overrides: Partial<NodeSummaryView> = {}): NodeSummaryView => ({
  nodeId,
  nodeLabel: null,
  labelWritable: true,
  reachable: true,
  identity: {
    vendorId: 4874,
    productId: 1,
    vendorName: 'Acme',
    productName: 'Plug',
    serialNumber: `SN-${nodeId}`,
    uniqueId: `U-${nodeId}`,
    hardwareVersion: 2,
    softwareVersion: 3,
    softwareVersionString: '1.0.3',
    attestation: { status: 'verified', checkedAt: '2026-10-29T10:00:00.000Z' },
  },
  endpointCount: 2,
  health: health(),
  ...overrides,
});

export const nodeList = (...nodes: NodeSummaryView[]): NodeListView => ({ fabricId: '42', nodes });

export const endpoint = (endpointId: number, overrides: Partial<EndpointView> = {}): EndpointView => ({
  endpointId,
  parentEndpointId: endpointId === 0 ? null : 0,
  deviceTypes: [{ deviceTypeId: 0x010a, revision: 3 }],
  profile: 'onOff',
  label: null,
  labelWritable: false,
  labels: [],
  bridged: null,
  clusters: [
    {
      clusterId: 0x0006,
      role: 'server',
      revision: 1,
      featureMap: 0,
      attributeIds: [0, 1],
      acceptedCommandIds: [0, 1, 2],
    },
  ],
  profiles: [],
  ...overrides,
});

export const detail = (nodeId: string, overrides: Partial<NodeDetailView> = {}): NodeDetailView => ({
  ...node(nodeId),
  fabricId: '42',
  administrators: [],
  attestationOverridden: false,
  observedAt: '2026-11-06T10:00:00.000Z',
  endpoints: [endpoint(0, { profile: 'generic', deviceTypes: [{ deviceTypeId: 0x0016, revision: 1 }] }), endpoint(1)],
  ...overrides,
});

export const stateEntry = (overrides: Partial<StateEntryView> = {}): StateEntryView => ({
  stateKey: 'onOff.onOff',
  reported: { value: true, observedAt: '2026-11-06T10:00:00.000Z', quality: 'good', source: 'subscription_report' },
  freshness: 'fresh',
  requested: { value: null, requestedAt: null, requestId: null },
  command: { state: 'none' },
  confirmed: false,
  uncertainActuation: false,
  ...overrides,
});

export const endpointState = (overrides: Partial<EndpointStateView> = {}): EndpointStateView => ({
  nodeId: '1',
  endpointId: 1,
  states: [],
  capabilities: [],
  ...overrides,
});
