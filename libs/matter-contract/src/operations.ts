import { z } from 'zod';
import { FeatureFamily, MAX_BACKUP_BODY_BYTES, MAX_STATE_SNAPSHOT_BYTES } from './constants';
import { capabilityReportSchema } from './capabilities';
import * as f from './families';

export type OperationDefinition = {
  id: string;
  family: FeatureFamily;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** OpenAPI-style path template. */
  path: string;
  /** Needs the release-compatibility headers. Health and version endpoints do not, so operators can troubleshoot. */
  versioned: boolean;
  summary: string;
  params?: z.ZodType;
  body?: z.ZodType;
  response: z.ZodType;
  /** Physical effects: a timeout is reported as `uncertain` and is never retried automatically. */
  physical?: boolean;
  /** Own body limit in bytes for the request and the response; the general message limit applies when absent. */
  bodyLimitBytes?: number;
  /** Carries fabric secrets: the sidecar refuses it on plain HTTP to a non-loopback address. */
  secretsOnWire?: true;
  /** Changes the fabric: refused while a snapshot or restore is in progress. */
  fabricMutating?: true;
  /** Served without the service token: the container probes, which reveal no versions. */
  anonymous?: true;
};

/** `const T` keeps each `id` a string literal so `OperationId` is a union of the real operation IDs. */
const op = <const T extends OperationDefinition>(definition: T): T => definition;

const DEFINITIONS = [
  op({
    id: 'health.live',
    family: 'health',
    method: 'GET',
    path: '/health/live',
    versioned: false,
    anonymous: true,
    summary: 'Liveness',
    response: f.liveResponseSchema,
  }),
  op({
    id: 'health.ready',
    family: 'health',
    method: 'GET',
    path: '/health/ready',
    versioned: false,
    anonymous: true,
    summary: 'Readiness',
    response: f.readyResponseSchema,
  }),
  op({
    id: 'health.version',
    family: 'health',
    method: 'GET',
    path: '/version',
    versioned: false,
    summary: 'Build and release versions',
    response: f.versionResponseSchema,
  }),
  op({
    id: 'health.capabilities',
    family: 'health',
    method: 'GET',
    path: '/v1/capabilities',
    versioned: true,
    summary: 'Capability report',
    response: capabilityReportSchema,
  }),
  op({
    id: 'fabric.get',
    family: 'fabric',
    method: 'GET',
    path: '/v1/fabric',
    versioned: true,
    summary: 'Fabric status',
    response: f.fabricStatusSchema,
  }),
  op({
    id: 'fabric.create',
    family: 'fabric',
    method: 'POST',
    path: '/v1/fabric',
    versioned: true,
    summary: 'Create the fabric',
    body: f.fabricCreateRequestSchema,
    response: f.fabricStatusSchema,
    physical: true,
    fabricMutating: true,
  }),
  op({
    id: 'commissioning.start',
    family: 'commissioning',
    method: 'POST',
    path: '/v1/commissioning/sessions',
    versioned: true,
    summary: 'Start commissioning; returns a pending session at once and reports progress by event',
    body: f.commissioningRequestSchema,
    response: f.commissioningSessionSchema,
    physical: true,
    fabricMutating: true,
    secretsOnWire: true,
  }),
  op({
    id: 'commissioning.get',
    family: 'commissioning',
    method: 'GET',
    path: '/v1/commissioning/sessions/{sessionId}',
    versioned: true,
    summary: 'Commissioning session',
    params: f.sessionParamsSchema,
    response: f.commissioningSessionSchema,
  }),
  op({
    id: 'commissioning.cancel',
    family: 'commissioning',
    method: 'DELETE',
    path: '/v1/commissioning/sessions/{sessionId}',
    versioned: true,
    summary: 'Cancel a commissioning session',
    params: f.sessionParamsSchema,
    response: f.commissioningSessionSchema,
  }),
  op({
    id: 'inventory.list',
    family: 'inventory',
    method: 'GET',
    path: '/v1/nodes',
    versioned: true,
    summary: 'List nodes',
    response: f.nodeListSchema,
  }),
  op({
    id: 'nodes.state.list',
    family: 'subscriptions',
    method: 'GET',
    path: '/v1/state',
    versioned: true,
    summary: 'Current values and subscription health of every node, from the subscription cache',
    response: f.nodeStateListSchema,
    bodyLimitBytes: MAX_STATE_SNAPSHOT_BYTES,
  }),
  op({
    id: 'nodes.state.get',
    family: 'subscriptions',
    method: 'GET',
    path: '/v1/nodes/{nodeId}/state',
    versioned: true,
    summary: 'Current values and subscription health of one node, from the subscription cache',
    params: f.nodeParamsSchema,
    response: f.nodeStateSnapshotSchema,
    bodyLimitBytes: MAX_STATE_SNAPSHOT_BYTES,
  }),
  op({
    id: 'nodes.events.read',
    family: 'subscriptions',
    method: 'POST',
    path: '/v1/nodes/{nodeId}/events/read',
    versioned: true,
    summary: 'Read the events a node still holds from an event number on, to recover what a subscription missed',
    params: f.nodeParamsSchema,
    body: f.eventReadRequestSchema,
    response: f.eventReadResultSchema,
  }),
  op({
    id: 'attributes.read',
    family: 'subscriptions',
    method: 'POST',
    path: '/v1/nodes/{nodeId}/attributes/read',
    versioned: true,
    summary: 'Read attribute values from the device now, and publish them as device.state events',
    params: f.nodeParamsSchema,
    body: f.attributeReadRequestSchema,
    response: f.attributeReadResultSchema,
  }),
  op({
    id: 'inventory.get',
    family: 'inventory',
    method: 'GET',
    path: '/v1/nodes/{nodeId}',
    versioned: true,
    summary: 'Get a node',
    params: f.nodeParamsSchema,
    response: f.nodeSchema,
  }),
  op({
    id: 'nodes.remove',
    family: 'commissioning',
    method: 'DELETE',
    path: '/v1/nodes/{nodeId}',
    versioned: true,
    summary: 'Remove a node from the fabric (RemoveFabric), or forget it without contacting the device',
    params: f.nodeParamsSchema,
    body: f.nodeRemoveRequestSchema,
    response: f.nodeRemoveResultSchema,
    physical: true,
    fabricMutating: true,
  }),
  op({
    id: 'nodes.share.open',
    family: 'commissioning',
    method: 'POST',
    path: '/v1/nodes/{nodeId}/commissioning-window',
    versioned: true,
    summary: 'Open an Enhanced Commissioning Window to share the node with another controller',
    params: f.nodeParamsSchema,
    body: f.shareOpenRequestSchema,
    response: f.shareWindowSchema,
    physical: true,
    fabricMutating: true,
    secretsOnWire: true,
  }),
  op({
    id: 'nodes.share.revoke',
    family: 'commissioning',
    method: 'DELETE',
    path: '/v1/nodes/{nodeId}/commissioning-window',
    versioned: true,
    summary: 'Close the commissioning window of a node',
    params: f.nodeParamsSchema,
    body: f.shareCloseRequestSchema,
    response: f.shareCloseResultSchema,
    physical: true,
    fabricMutating: true,
  }),
  op({
    id: 'commands.invoke',
    family: 'commands',
    method: 'POST',
    path: '/v1/nodes/{nodeId}/commands',
    versioned: true,
    summary: 'Invoke a command',
    params: f.nodeParamsSchema,
    body: f.commandRequestSchema,
    response: f.commandResultSchema,
    physical: true,
  }),
  op({
    id: 'subscriptions.list',
    family: 'subscriptions',
    method: 'GET',
    path: '/v1/subscriptions',
    versioned: true,
    summary: 'Health of the managed subscription to each node',
    response: f.subscriptionStatusListSchema,
  }),
  op({
    id: 'subscriptions.create',
    family: 'subscriptions',
    method: 'POST',
    path: '/v1/subscriptions',
    versioned: true,
    summary: 'Create a subscription',
    body: f.subscriptionRequestSchema,
    response: f.subscriptionSchema,
  }),
  op({
    id: 'subscriptions.delete',
    family: 'subscriptions',
    method: 'DELETE',
    path: '/v1/subscriptions/{subscriptionId}',
    versioned: true,
    summary: 'Close a subscription',
    params: f.subscriptionParamsSchema,
    response: f.subscriptionSchema,
  }),
  op({
    id: 'thread.get',
    family: 'thread',
    method: 'GET',
    path: '/v1/thread/network',
    versioned: true,
    summary: 'Thread network status',
    response: f.threadNetworkSchema,
  }),
  op({
    id: 'thread.set',
    family: 'thread',
    method: 'PUT',
    path: '/v1/thread/dataset',
    versioned: true,
    summary: 'Set the Thread dataset',
    body: f.threadDatasetRequestSchema,
    response: f.threadNetworkSchema,
    physical: true,
  }),
  op({
    id: 'ota.start',
    family: 'ota',
    method: 'POST',
    path: '/v1/ota/updates',
    versioned: true,
    summary: 'Start an OTA update',
    body: f.otaRequestSchema,
    response: f.otaUpdateSchema,
    physical: true,
  }),
  op({
    id: 'ota.get',
    family: 'ota',
    method: 'GET',
    path: '/v1/ota/updates/{updateId}',
    versioned: true,
    summary: 'OTA update status',
    params: f.otaParamsSchema,
    response: f.otaUpdateSchema,
  }),
  op({
    id: 'backup.snapshot',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/snapshot',
    versioned: true,
    summary: 'Take a consistent snapshot of the sidecar storage',
    body: f.backupSnapshotRequestSchema,
    response: f.backupSnapshotSchema,
    bodyLimitBytes: MAX_BACKUP_BODY_BYTES,
    secretsOnWire: true,
  }),
  op({
    id: 'backup.restore.stage',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/restore/stage',
    versioned: true,
    summary: 'Stage and validate a snapshot without touching live storage',
    body: f.backupStageRequestSchema,
    response: f.backupStageSchema,
    bodyLimitBytes: MAX_BACKUP_BODY_BYTES,
    secretsOnWire: true,
  }),
  op({
    id: 'backup.restore.commit',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/restore/commit',
    versioned: true,
    summary: 'Swap the staged storage in, keep the previous one as a rollback copy, then verify',
    body: f.backupStageIdSchema,
    response: f.backupRestoreResultSchema,
    physical: true,
    fabricMutating: true,
    secretsOnWire: true,
  }),
  op({
    id: 'backup.restore.rollback',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/restore/rollback',
    versioned: true,
    summary: 'Swap the rollback copy of the previous storage back in',
    body: f.backupStageIdSchema,
    response: f.backupRestoreResultSchema,
    physical: true,
    fabricMutating: true,
    secretsOnWire: true,
  }),
  op({
    id: 'backup.restore.finalize',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/restore/finalize',
    versioned: true,
    summary: 'Delete the rollback copy once the plugin has committed too',
    body: f.backupStageIdSchema,
    response: f.backupRestoreResultSchema,
    secretsOnWire: true,
  }),
  op({
    id: 'backup.restore.abort',
    family: 'backup',
    method: 'POST',
    path: '/v1/backup/restore/abort',
    versioned: true,
    summary: 'Discard staged data',
    body: f.backupStageIdSchema,
    response: f.backupRestoreResultSchema,
    secretsOnWire: true,
  }),
];

export type OperationId = (typeof DEFINITIONS)[number]['id'];
/** The definition of one operation, with its exact schemas. */
export type OperationById<Id extends OperationId> = Extract<(typeof DEFINITIONS)[number], { id: Id }>;
/** What a successful call returns, after validation. */
export type OperationResponse<Id extends OperationId> = z.infer<OperationById<Id>['response']>;
/** The path parameters, or `undefined` for an operation without any. */
export type OperationParams<Id extends OperationId> =
  OperationById<Id> extends { params: infer Schema extends z.ZodType } ? z.input<Schema> : undefined;
/** The request body before validation, or `undefined` for an operation without one. */
export type OperationBody<Id extends OperationId> =
  OperationById<Id> extends { body: infer Schema extends z.ZodType } ? z.input<Schema> : undefined;
export type TypedOperation = OperationDefinition & { id: OperationId };
export const OPERATIONS: readonly TypedOperation[] = DEFINITIONS;

export const EVENTS_PATH = '/v1/events';

export type OperationMatch = { operation: TypedOperation; params: Record<string, string> };

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function matchPath(template: string, path: string): Record<string, string> | null {
  const expected = template.split('/');
  const actual = path.split('/');
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const segment = expected[index];
    if (segment.startsWith('{') && segment.endsWith('}')) {
      if (actual[index] === '') return null;
      const decoded = safeDecode(actual[index]);
      if (decoded === null) return null;
      params[segment.slice(1, -1)] = decoded;
    } else if (segment !== actual[index]) {
      return null;
    }
  }
  return params;
}

export type RouteLookup =
  { kind: 'match'; match: OperationMatch } | { kind: 'method-not-allowed' } | { kind: 'not-found' };

export function findOperation(method: string, path: string): RouteLookup {
  let pathExists = false;
  for (const operation of OPERATIONS) {
    const params = matchPath(operation.path, path);
    if (!params) continue;
    if (operation.method === method) return { kind: 'match', match: { operation, params } };
    pathExists = true;
  }
  return pathExists ? { kind: 'method-not-allowed' } : { kind: 'not-found' };
}
