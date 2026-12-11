import {
  COMPATIBILITY_TABLE,
  ERROR_STATUS,
  FEATURE_FAMILIES,
  MAX_STATE_SNAPSHOT_BYTES,
  MAX_MESSAGE_BYTES,
  OPERATIONS,
  SERVICE_TOKEN_PATTERN,
  WIRE_VERSION,
  buildError,
  buildRequestHeaders,
  combinationForPlugin,
  expectedSidecarVersion,
  isHostSupported,
  releaseLine,
  sameRelease,
  capabilityReportSchema,
  clientMessageSchema,
  commandOutcomePayloadSchema,
  commandRequestSchema,
  commissioningRequestSchema,
  correlationSchema,
  cursorSchema,
  errorEnvelopeSchema,
  eventEnvelopeSchema,
  findOperation,
  formatCursor,
  isWellFormedVersion,
  matterId64Schema,
  minimumAttraccessVersion,
  parseCursor,
  serverMessageSchema,
  subscriptionRequestSchema,
  threadDatasetRequestSchema,
} from './index';
import * as families from './families';
import { utf8Length } from './labels';

const id = '11111111-1111-4111-8111-111111111111';
const correlation = { correlationId: id, causationId: null, initiator: { userId: null, requestId: null } };
const event = {
  eventId: id,
  schemaVersion: 1,
  type: 'sidecar.lifecycle',
  timestamp: '2026-10-29T10:00:00.000Z',
  correlation,
  streamInstanceId: id,
  sequence: 1,
  payload: { phase: 'started' },
};

describe('primitives', () => {
  it('encodes 64-bit identifiers as validated decimal strings', () => {
    expect(matterId64Schema.safeParse('18446744073709551615').success).toBe(true);
    expect(matterId64Schema.safeParse('18446744073709551616').success).toBe(false);
    expect(matterId64Schema.safeParse('007').success).toBe(false);
    expect(matterId64Schema.safeParse(5).success).toBe(false);
    expect(matterId64Schema.safeParse('xyz').success).toBe(false);
  });

  it('requires a full correlation context', () => {
    expect(correlationSchema.safeParse(correlation).success).toBe(true);
    expect(correlationSchema.safeParse({ correlationId: 'nope' }).success).toBe(false);
  });

  it('rejects unknown fields everywhere', () => {
    expect(correlationSchema.safeParse({ ...correlation, extra: 1 }).success).toBe(false);
  });
});

describe('errors', () => {
  it('maps every code to a documented status', () => {
    expect(ERROR_STATUS).toMatchObject({
      validation_failed: 400,
      unauthorized: 401,
      payload_too_large: 413,
      incompatible_release: 409,
      unsupported_wire_version: 426,
      unsupported_capability: 501,
      sidecar_unavailable: 503,
      timeout: 504,
      already_commissioned: 409,
      device_unreachable: 409,
      attestation_override_disabled: 403,
      label_not_writable: 409,
      label_rejected: 409,
      storage_owned: 409,
      storage_unavailable: 503,
    });
  });

  it('builds valid envelopes and never marks an uncertain outcome retryable', () => {
    const envelope = buildError('timeout', 'too slow', id, { outcome: 'uncertain', retryable: true });
    expect(errorEnvelopeSchema.parse(envelope).error).toMatchObject({ retryable: false, outcome: 'uncertain' });
    expect(buildError('sidecar_unavailable', 'x', id).error.retryable).toBe(true);
    expect(buildError('storage_unavailable', 'x', id).error.retryable).toBe(true);
    expect(buildError('storage_owned', 'x', id).error.retryable).toBe(false);
    expect(buildError('label_rejected', 'x', id).error.retryable).toBe(false);
    expect(buildError('validation_failed', 'x', id, { details: { path: 'a' } }).error.details).toEqual({ path: 'a' });
  });
});

describe('capabilities and operations', () => {
  it('covers all eight families', () => {
    expect(FEATURE_FAMILIES).toHaveLength(8);
    for (const family of FEATURE_FAMILIES) {
      expect(OPERATIONS.some((operation) => operation.family === family)).toBe(true);
    }
  });

  it('validates a capability report', () => {
    const capabilities = FEATURE_FAMILIES.map((family) => ({ family, defined: true, available: false, reason: 'x' }));
    expect(capabilityReportSchema.safeParse({ capabilities }).success).toBe(true);
    expect(capabilityReportSchema.safeParse({ capabilities: capabilities.slice(1) }).success).toBe(false);
  });

  it('routes known paths and rejects unknown ones without fallthrough', () => {
    expect(findOperation('GET', '/v1/nodes/42')).toMatchObject({ kind: 'match' });
    expect(findOperation('POST', '/v1/nodes')).toEqual({ kind: 'method-not-allowed' });
    expect(findOperation('GET', '/v2/nodes')).toEqual({ kind: 'not-found' });
    expect(findOperation('GET', '/v1/nodes/%E0%A4%A')).toEqual({ kind: 'not-found' });
    expect(findOperation('GET', '/v1/nodes/')).toEqual({ kind: 'not-found' });
  });

  it('has unique operation ids and a spec per family example', () => {
    expect(new Set(OPERATIONS.map((operation) => operation.id)).size).toBe(OPERATIONS.length);
  });
});

describe('families', () => {
  it('validates the commissioning request and accepts secrets only in requests', () => {
    expect(commissioningRequestSchema.safeParse({ setupCode: '34970112332' }).success).toBe(true);
    expect(commissioningRequestSchema.safeParse({ setupCode: 'abc' }).success).toBe(false);
    // The QR payload is capped like the plugin caps it: 512 characters after `MT:`.
    expect(commissioningRequestSchema.safeParse({ setupCode: `MT:${'A'.repeat(512)}` }).success).toBe(true);
    expect(commissioningRequestSchema.safeParse({ setupCode: `MT:${'A'.repeat(513)}` }).success).toBe(false);
    expect(Object.keys(families.commissioningSessionSchema.shape)).not.toContain('setupCode');
    expect(Object.keys(families.threadNetworkSchema.shape)).not.toContain('activeDataset');
    expect(threadDatasetRequestSchema.safeParse({ activeDataset: '0e08' }).success).toBe(true);
  });

  it('caps device type IDs at uint32', () => {
    const base = { endpointId: 1, parentEndpointId: null, clusters: [], bridged: null };
    expect(
      families.endpointSchema.safeParse({ ...base, deviceTypes: [{ deviceTypeId: 0xffff_ffff, revision: 1 }] }).success,
    ).toBe(true);
    expect(
      families.endpointSchema.safeParse({ ...base, deviceTypes: [{ deviceTypeId: 0x1_0000_0000, revision: 1 }] })
        .success,
    ).toBe(false);
    expect(families.endpointSchema.safeParse({ ...base, deviceTypes: [0xffff_ffff] }).success).toBe(false);
  });

  it('describes the inventory with identity, bounded clusters and bridged data', () => {
    const node = {
      nodeId: '5',
      reachable: true,
      vendorId: 4_874,
      productId: 1,
      vendorName: 'Acme',
      productName: 'Plug',
      serialNumber: 'SN1',
      uniqueId: 'U1',
      hardwareVersion: 1,
      softwareVersion: 3,
      softwareVersionString: '1.0.3',
      attestation: { status: 'verified', checkedAt: '2026-10-29T10:00:00.000Z' },
      observedAt: null,
      endpoints: [
        {
          endpointId: 1,
          parentEndpointId: 0,
          deviceTypes: [{ deviceTypeId: 266, revision: 1 }],
          clusters: [
            { clusterId: 6, role: 'server', revision: 5, featureMap: 1, attributeIds: [0], acceptedCommandIds: [0, 1] },
          ],
          bridged: {
            uniqueId: 'B1',
            nodeLabel: null,
            vendorName: null,
            productName: null,
            serialNumber: null,
            reachable: true,
          },
        },
      ],
    };
    expect(families.nodeListSchema.safeParse({ fabricId: '1', nodes: [node] }).success).toBe(true);
    expect(families.nodeListSchema.safeParse({ fabricId: null, nodes: [] }).success).toBe(true);
    expect(families.nodeListSchema.safeParse({ nodes: [] }).success).toBe(false);
    expect(families.nodeSchema.safeParse({ ...node, attestation: { status: 'bogus', checkedAt: null } }).success).toBe(
      false,
    );
    const cluster = node.endpoints[0].clusters[0];
    const oversized = { ...node.endpoints[0], clusters: [{ ...cluster, attributeIds: new Array(513).fill(1) }] };
    expect(families.endpointSchema.safeParse(oversized).success).toBe(false);
  });

  it('keeps the subscription interval invariant in the shared schema', () => {
    const base = { nodeId: '1', minIntervalSec: 1, maxIntervalSec: 5 };
    expect(subscriptionRequestSchema.safeParse(base).success).toBe(true);
    expect(subscriptionRequestSchema.safeParse({ ...base, minIntervalSec: 6 }).success).toBe(false);
  });

  it('defaults the names an older answer does not carry and bounds the ones it does', () => {
    const endpoint = { endpointId: 1, parentEndpointId: 0, deviceTypes: [], clusters: [], bridged: null };
    expect(families.endpointSchema.parse(endpoint)).toMatchObject({ label: null, labelWritable: false, labels: [] });
    expect(families.nodeLabelRequestSchema.parse({ label: '' })).toEqual({ endpointId: 0, label: '' });
    expect(families.nodeLabelRequestSchema.safeParse({ label: 'x'.repeat(32) }).success).toBe(true);
    expect(families.nodeLabelRequestSchema.safeParse({ label: 'x'.repeat(33) }).success).toBe(false);
    // Matter counts bytes: 30 characters with two umlauts and an eszett are 33 bytes, too long for a device.
    expect(utf8Length('Küchentür Werkstatt Erdgeschoß')).toBe(33);
    expect(families.nodeLabelRequestSchema.safeParse({ label: 'Küchentür Werkstatt Erdgeschoß' }).success).toBe(false);
    expect(families.nodeLabelRequestSchema.safeParse({ label: 'ü'.repeat(16) }).success).toBe(true);
    expect(
      families.nodeLabelResultSchema.safeParse({ nodeId: '1', endpointId: 0, label: 'ü'.repeat(17) }).success,
    ).toBe(false);
    expect(findOperation('PUT', '/v1/nodes/5/label')).toMatchObject({
      match: { operation: { id: 'nodes.label.write', physical: true } },
    });
  });

  it('gives the state snapshots a response limit above the general message limit', () => {
    expect(MAX_STATE_SNAPSHOT_BYTES).toBeGreaterThan(MAX_MESSAGE_BYTES);
    for (const id of ['nodes.state.list', 'nodes.state.get']) {
      expect(OPERATIONS.find((operation) => operation.id === id)?.bodyLimitBytes).toBe(MAX_STATE_SNAPSHOT_BYTES);
    }
  });

  it('keeps requested, accepted and reported outcomes distinct', () => {
    const request = { requestId: id, endpointId: 1, clusterId: 6, commandId: 1 };
    expect(commandRequestSchema.parse(request).payload).toEqual({});
    expect(commandRequestSchema.safeParse({ ...request, deadlineMs: 0 }).success).toBe(false);
    expect(commandRequestSchema.parse({ ...request, timed: true }).timed).toBe(true);
    expect(commandRequestSchema.safeParse({ ...request, timed: 'yes' }).success).toBe(false);
    for (const outcome of ['requested', 'accepted', 'reported', 'uncertain']) {
      expect(
        families.commandResultSchema.safeParse({ requestId: id, outcome, acceptedAt: null, reportedAt: null }).success,
      ).toBe(true);
    }
  });

  it.each([
    ['fabric', families.fabricStatusSchema, { state: 'uninitialized', fabricId: null, rootCertFingerprint: null }],
    ['inventory', families.nodeListSchema, { fabricId: null, nodes: [] }],
    ['subscription', families.subscriptionSchema, { subscriptionId: id, nodeId: '1', state: 'active' }],
    ['ota', families.otaUpdateSchema, { updateId: id, nodeId: '1', state: 'queued', outcome: 'requested' }],
    [
      'version',
      families.versionResponseSchema,
      {
        build: { version: '1', commit: 'a' },
        sidecar: '1.0.0',
        matterJs: '0.18.0',
        wireVersion: 1,
      },
    ],
  ])('accepts a valid %s example and rejects a broken one', (_name, schema, example) => {
    expect(schema.safeParse(example).success).toBe(true);
    expect(schema.safeParse({ ...example, unexpected: true }).success).toBe(false);
  });
});

describe('events and messages', () => {
  it('requires id, schema version, timestamp, correlation, stream and sequence', () => {
    expect(eventEnvelopeSchema.safeParse(event).success).toBe(true);
    for (const key of ['eventId', 'schemaVersion', 'timestamp', 'correlation', 'streamInstanceId', 'sequence']) {
      const rest: Record<string, unknown> = { ...event };
      delete rest[key];
      expect(eventEnvelopeSchema.safeParse(rest).success).toBe(false);
    }
    expect(eventEnvelopeSchema.safeParse({ ...event, timestamp: 'yesterday' }).success).toBe(false);
    expect(eventEnvelopeSchema.safeParse({ ...event, sequence: 0 }).success).toBe(false);
  });

  it('validates device.state and command.outcome payloads by type', () => {
    const state = {
      nodeId: '5',
      endpointId: 1,
      clusterId: 6,
      attributeId: 0,
      value: true,
      observedAt: '2026-10-29T10:00:00.000Z',
      source: 'subscription_report',
    };
    expect(eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: state }).success).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({
        ...event,
        type: 'device.state',
        payload: { ...state, fault: { code: 'x', message: 'y' } },
      }).success,
    ).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { ...state, fabricId: '1' } }).success,
    ).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { ...state, fabricId: 'x' } }).success,
    ).toBe(false);
    expect(eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { nodeId: '5' } }).success).toBe(
      false,
    );
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { phase: 'started' } }).success,
    ).toBe(false);
    const outcome = {
      requestId: id,
      outcome: 'accepted',
      acceptedAt: null,
      reportedAt: null,
      nodeId: '5',
      endpointId: 1,
    };
    expect(eventEnvelopeSchema.safeParse({ ...event, type: 'command.outcome', payload: outcome }).success).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({
        ...event,
        type: 'command.outcome',
        payload: { ...outcome, fabricId: '1', failureCode: 'timeout' },
      }).success,
    ).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'command.outcome', payload: { ...outcome, outcome: 'done' } })
        .success,
    ).toBe(false);
    // Types without an implementation keep the opaque slot.
    expect(eventEnvelopeSchema.safeParse({ ...event, type: 'thread.changed', payload: { anything: 1 } }).success).toBe(
      true,
    );
    const changed = (payload: unknown) =>
      eventEnvelopeSchema.safeParse({ ...event, type: 'fabric.changed', payload }).success;
    expect(changed({ state: 'initialized', fabricId: '1' })).toBe(true);
    expect(changed({ state: 'recovery_required', fabricId: null })).toBe(false);
    expect(changed({ anything: 1 })).toBe(false);
  });

  it('validates device.event payloads with a stable identity and bounded data', () => {
    const deviceEvent = {
      fabricId: '1',
      nodeId: '5',
      endpointId: 1,
      clusterId: 0x101,
      eventId: 2,
      eventNumber: '18446744073709551615',
      priority: 'critical',
      deviceTimestamp: '2026-10-29T10:00:00.000Z',
      systemTimestampMs: null,
      receivedAt: '2026-10-29T10:00:01.000Z',
      data: { lockOperationType: 1, operationSource: 3, fabricIndex: null },
      source: 'subscription',
    };
    const parse = (payload: unknown) => eventEnvelopeSchema.safeParse({ ...event, type: 'device.event', payload });
    expect(parse(deviceEvent).success).toBe(true);
    expect(parse({ ...deviceEvent, priming: true, source: 'read', data: null }).success).toBe(true);
    // The event number is 64 bits and travels as a decimal string.
    expect(parse({ ...deviceEvent, eventNumber: 7 }).success).toBe(false);
    expect(parse({ ...deviceEvent, eventNumber: '18446744073709551616' }).success).toBe(false);
    expect(parse({ ...deviceEvent, priority: 'urgent' }).success).toBe(false);
    expect(parse({ ...deviceEvent, source: 'subscription_report' }).success).toBe(false);
    expect(parse({ ...deviceEvent, priming: false }).success).toBe(false);
    const withoutFabric: Record<string, unknown> = { ...deviceEvent };
    delete withoutFabric.fabricId;
    expect(parse(withoutFabric).success).toBe(false);
  });

  it('validates subscription.report health and the priming marker of device.state', () => {
    const health = {
      fabricId: '1',
      nodeId: '5',
      connectionState: 'connected',
      subscriptionActive: true,
      maxIntervalSec: 60,
      intermittent: true,
      icd: {
        operatingMode: 'lit',
        idleModeDurationSec: 3600,
        activeModeDurationMs: 300,
        checkInRegistered: true,
        sessionIdleIntervalMs: 5000,
        sessionActiveIntervalMs: 300,
      },
      lastReportAt: '2026-10-29T10:00:00.000Z',
      lastAliveAt: '2026-10-29T10:00:00.000Z',
      maxEventNumber: '42',
      reason: 'subscription_established',
      changedAt: '2026-10-29T10:00:00.000Z',
      state: 'sleeping',
      stateSince: '2026-10-29T10:00:00.000Z',
      fault: null,
    };
    const parse = (payload: unknown) =>
      eventEnvelopeSchema.safeParse({ ...event, type: 'subscription.report', payload });
    const facts = { uniqueId: 'U', nodeLabel: null, vendorName: null, productName: null, serialNumber: null };
    expect(parse({ ...health, state: 'faulted', fault: 'lock_jammed', device: facts }).success).toBe(true);
    expect(parse({ ...health, state: 'detached' }).success).toBe(false);
    expect(parse({ ...health, fault: 'smoke' }).success).toBe(false);
    expect(parse(health).success).toBe(true);
    expect(parse({ ...health, icd: null, maxIntervalSec: null, lastReportAt: null }).success).toBe(true);
    expect(parse({ ...health, connectionState: 'online' }).success).toBe(false);
    expect(parse({ ...health, reason: 'battery_low' }).success).toBe(false);
    expect(parse({ anything: 1 }).success).toBe(false);
    const state = {
      nodeId: '5',
      endpointId: 1,
      clusterId: 6,
      attributeId: 0,
      value: true,
      observedAt: '2026-10-29T10:00:00.000Z',
      source: 'subscription_report',
    };
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { ...state, priming: true } }).success,
    ).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({ ...event, type: 'device.state', payload: { ...state, priming: false } }).success,
    ).toBe(false);
  });

  it('routes the snapshot, event recovery and subscription status operations', () => {
    const route = (method: string, path: string) => {
      const found = findOperation(method, path);
      return found.kind === 'match' ? [found.match.operation.id, found.match.params] : found.kind;
    };
    expect(route('GET', '/v1/state')).toEqual(['nodes.state.list', {}]);
    expect(route('GET', '/v1/nodes/5/state')).toEqual(['nodes.state.get', { nodeId: '5' }]);
    expect(route('POST', '/v1/nodes/5/events/read')).toEqual(['nodes.events.read', { nodeId: '5' }]);
    expect(route('GET', '/v1/subscriptions')).toEqual(['subscriptions.list', {}]);
    expect(route('GET', '/v1/nodes/5')).toEqual(['inventory.get', { nodeId: '5' }]);
    const read = families.eventReadResultSchema.safeParse({
      fabricId: '1',
      nodeId: '5',
      status: 'unavailable',
      reason: 'asleep',
      eventMin: '10',
      oldestEventNumber: null,
      newestEventNumber: null,
      hasMore: false,
      events: [],
    });
    expect(read.success).toBe(true);
    expect(families.eventReadRequestSchema.safeParse({ eventMin: 10 }).success).toBe(false);
    expect(families.eventReadRequestSchema.safeParse({ eventMin: '10', deadlineMs: 5_000 }).success).toBe(true);
  });

  it('round-trips cursors and rejects malformed ones', () => {
    const cursor = formatCursor(id, 7);
    expect(cursorSchema.safeParse(cursor).success).toBe(true);
    expect(parseCursor(cursor)).toEqual({ streamInstanceId: id, sequence: 7 });
    expect(parseCursor('garbage')).toBeNull();
  });

  it('accepts only wire version 1 in client messages', () => {
    expect(clientMessageSchema.safeParse({ type: 'resume', wireVersion: WIRE_VERSION }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type: 'resume', wireVersion: 2 }).success).toBe(false);
    expect(clientMessageSchema.safeParse({ type: 'ping', wireVersion: 1, extra: 1 }).success).toBe(false);
  });

  it('validates server messages', () => {
    expect(serverMessageSchema.safeParse({ type: 'event', cursor: formatCursor(id, 1), event }).success).toBe(true);
    expect(
      serverMessageSchema.safeParse({
        type: 'reconciliation-required',
        reason: 'evicted',
        snapshot: 'unavailable',
        streamInstanceId: id,
      }).success,
    ).toBe(true);
    expect(serverMessageSchema.safeParse({ type: 'error', ...buildError('timeout', 'x', id) }).success).toBe(true);
    expect(serverMessageSchema.safeParse({ type: 'nope' }).success).toBe(false);
  });
});

describe('compatibility table', () => {
  it('lists exactly one combination for wire version 1', () => {
    expect(COMPATIBILITY_TABLE).toHaveLength(1);
    expect(COMPATIBILITY_TABLE[0].wireVersion).toBe(WIRE_VERSION);
    expect(minimumAttraccessVersion()).toBe('2.0.0-0');
    expect(minimumAttraccessVersion({ ...COMPATIBILITY_TABLE[0], attraccess: '>=1.12.0 <2' })).toBe('1.12.0');
    expect(() => minimumAttraccessVersion({ ...COMPATIBILITY_TABLE[0], attraccess: 'not a range' })).toThrow();
    expect(() => minimumAttraccessVersion({ ...COMPATIBILITY_TABLE[0], attraccess: '<0.0.0' })).toThrow();
  });

  it('lists each plugin release line once, so combinationForPlugin is unambiguous', () => {
    const lines = COMPATIBILITY_TABLE.map((entry) => releaseLine(entry.plugin));
    expect(lines).not.toContain(undefined);
    expect(new Set(lines).size).toBe(COMPATIBILITY_TABLE.length);
  });

  it('recognizes well-formed versions only', () => {
    expect(isWellFormedVersion('1.11.0')).toBe(true);
    expect(isWellFormedVersion('1.11.0-rc.1')).toBe(true);
    expect(isWellFormedVersion('v1.11.0')).toBe(false);
    expect(isWellFormedVersion('1.11.0\nX: y')).toBe(false);
    expect(isWellFormedVersion(undefined)).toBe(false);
    expect(isWellFormedVersion(`1.0.0-${'a'.repeat(80)}`)).toBe(false);
  });
});

describe('client helpers', () => {
  it('pairs a plugin release with its sidecar release and checks the host range', () => {
    const entry = COMPATIBILITY_TABLE[0];
    expect(expectedSidecarVersion(entry.plugin)).toBe(entry.sidecar);
    expect(expectedSidecarVersion('9.9.9')).toBeUndefined();
    expect(isHostSupported(entry.plugin, '2.0.0')).toBe(true);
    expect(isHostSupported(entry.plugin, '2.0.0-beta.1')).toBe(true);
    // Development builds report the last released version until the next release, so every 2.0.0 prerelease counts.
    expect(isHostSupported(entry.plugin, '2.0.0-beta.0')).toBe(true);
    expect(isHostSupported(entry.plugin, '1.10.0')).toBe(false);
    expect(isHostSupported('9.9.9', '1.11.0')).toBe(false);
  });

  it.each(['0.5.4', '0.5.4-alpha.0', '0.5.4-nightly.1211.1', '0.5.4+abc'])(
    'matches the published plugin version %s to the 0.5.4 table entry',
    (version) => {
      expect(combinationForPlugin(version)).toBe(COMPATIBILITY_TABLE[0]);
      expect(expectedSidecarVersion(version)).toBe('0.5.4-alpha.0');
      expect(isHostSupported(version, '2.0.0')).toBe(true);
      expect(releaseLine(version)).toBe('0.5.4');
      expect(sameRelease(version, '0.5.4-alpha.0')).toBe(true);
    },
  );

  it.each(['0.5.3', '0.5.5', '0.6.0-alpha.0', '1.5.4', '0.5', 'latest', '', 'v0.5.4', ' 0.5.4', '0.5.4\n'])(
    'does not match another release line or an invalid version: "%s"',
    (version) => {
      expect(combinationForPlugin(version)).toBeUndefined();
      expect(expectedSidecarVersion(version)).toBeUndefined();
      expect(isHostSupported(version, '2.0.0')).toBe(false);
      expect(sameRelease(version, '0.5.4-alpha.0')).toBe(false);
      expect(sameRelease('0.5.4-alpha.0', version)).toBe(false);
    },
  );

  it('never treats two invalid versions as the same release', () => {
    expect(releaseLine('nope')).toBeUndefined();
    expect(sameRelease('nope', 'nope')).toBe(false);
    expect(sameRelease('', '')).toBe(false);
    expect(sameRelease(undefined, undefined)).toBe(false);
    expect(sameRelease(null, '0.5.1')).toBe(false);
  });

  it('builds the full header set with a bearer token only when given', () => {
    const base = {
      attraccessVersion: '2.0.0',
      pluginVersion: '0.5.1-alpha.0',
      sidecarVersion: '0.5.1-alpha.0',
      correlationId: id,
    };
    expect(buildRequestHeaders({ ...base, deadlineMs: 1500.2, token: 'x'.repeat(32) })).toEqual({
      'x-matter-wire-version': '1',
      'x-attraccess-version': '2.0.0',
      'x-matter-plugin-version': '0.5.1-alpha.0',
      'x-matter-sidecar-version': '0.5.1-alpha.0',
      'x-correlation-id': id,
      'x-request-deadline-ms': '1501',
      authorization: `Bearer ${'x'.repeat(32)}`,
    });
    expect(buildRequestHeaders(base).authorization).toBeUndefined();
  });

  it('accepts only 32-512 printable ASCII characters as a service token', () => {
    expect(SERVICE_TOKEN_PATTERN.test('a'.repeat(32))).toBe(true);
    expect(SERVICE_TOKEN_PATTERN.test('a'.repeat(512))).toBe(true);
    expect(SERVICE_TOKEN_PATTERN.test('a'.repeat(31))).toBe(false);
    expect(SERVICE_TOKEN_PATTERN.test('a'.repeat(513))).toBe(false);
    expect(SERVICE_TOKEN_PATTERN.test(`${'a'.repeat(31)} `)).toBe(false);
    expect(SERVICE_TOKEN_PATTERN.test(`${'a'.repeat(31)}é`)).toBe(false);
  });
});

describe('commissioning, removal and sharing', () => {
  const session = {
    sessionId: id,
    state: 'failed',
    step: 'attestation',
    nodeId: null,
    outcome: 'failed',
    failure: { code: 'attestation_failed', attestationFindings: ['PaaNotTrusted'] },
    attestation: { status: 'failed', findings: ['PaaNotTrusted'] },
    attestationOverrideAllowed: false,
    startedAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:01.000Z',
    finishedAt: '2026-11-20T10:00:01.000Z',
  };

  it('accepts the override only as an explicit confirmation', () => {
    const base = { setupCode: '34970112332' };
    expect(commissioningRequestSchema.safeParse({ ...base, attestationOverride: { confirmed: true } }).success).toBe(
      true,
    );
    expect(commissioningRequestSchema.safeParse({ ...base, attestationOverride: { confirmed: false } }).success).toBe(
      false,
    );
    expect(commissioningRequestSchema.safeParse({ ...base, attestationOverride: true }).success).toBe(false);
  });

  it('validates sessions and keeps every secret out of them', () => {
    expect(families.commissioningSessionSchema.safeParse(session).success).toBe(true);
    expect(families.commissioningSessionSchema.safeParse({ ...session, setupCode: '1' }).success).toBe(false);
    expect(families.commissioningSessionSchema.safeParse({ ...session, step: 'bogus' }).success).toBe(false);
    for (const schema of [families.commissioningSessionSchema, families.commissioningProgressPayloadSchema]) {
      for (const key of Object.keys(schema.shape))
        expect(['setupCode', 'manualCode', 'qrCode', 'passcode']).not.toContain(key);
    }
  });

  it('types the commissioning.progress payload', () => {
    const envelope = {
      eventId: id,
      schemaVersion: 1,
      type: 'commissioning.progress',
      timestamp: '2026-11-20T10:00:00.000Z',
      correlation: { correlationId: id, causationId: null, initiator: { userId: null, requestId: null } },
      streamInstanceId: id,
      sequence: 1,
      payload: { sessionId: id, step: 'pase', state: 'running', nodeId: null, failure: null },
    };
    expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(
      eventEnvelopeSchema.safeParse({ ...envelope, payload: { ...envelope.payload, setupCode: '34970112332' } })
        .success,
    ).toBe(false);
  });

  it('marks the physical operations and the ones that carry codes', () => {
    const byId = (operationId: string) => OPERATIONS.find((operation) => operation.id === operationId);
    for (const operationId of ['commissioning.start', 'nodes.remove', 'nodes.share.open', 'nodes.share.revoke']) {
      expect(byId(operationId)?.physical).toBe(true);
    }
    expect(byId('commissioning.start')?.secretsOnWire).toBe(true);
    expect(byId('nodes.share.open')?.secretsOnWire).toBe(true);
    expect(findOperation('DELETE', '/v1/nodes/42')).toMatchObject({ kind: 'match' });
    expect(findOperation('DELETE', `/v1/commissioning/sessions/${id}`)).toMatchObject({ kind: 'match' });
  });

  it('bounds the sharing window to 180-900 seconds', () => {
    expect(families.shareOpenRequestSchema.parse({}).timeoutSec).toBe(180);
    expect(families.shareOpenRequestSchema.safeParse({ timeoutSec: 179 }).success).toBe(false);
    expect(families.shareOpenRequestSchema.safeParse({ timeoutSec: 901 }).success).toBe(false);
    expect(Object.keys(families.nodeRemoveResultSchema.shape)).not.toContain('manualCode');
  });

  it('keeps the command result honest: a failure code only travels as data, never as success', () => {
    const result = { requestId: id, outcome: 'failed', acceptedAt: null, reportedAt: null };
    expect(families.commandResultSchema.parse({ ...result, failureCode: families.COMMAND_NOT_SENT }).failureCode).toBe(
      'not_sent',
    );
    expect(families.commandResultSchema.safeParse({ ...result, failureCode: '' }).success).toBe(false);
    const outcome = { ...result, nodeId: '5', endpointId: 1, failureCode: 'UNSUPPORTED_COMMAND' };
    expect(commandOutcomePayloadSchema.safeParse(outcome).success).toBe(true);
  });

  it('routes attribute writes as a physical commands operation answered like an invoke', () => {
    expect(findOperation('POST', '/v1/nodes/5/attributes/write')).toMatchObject({
      kind: 'match',
      match: {
        operation: { id: 'attributes.write', family: 'commands', physical: true, versioned: true },
        params: { nodeId: '5' },
      },
    });
    expect(OPERATIONS.find((operation) => operation.id === 'attributes.write')?.response).toBe(
      families.commandResultSchema,
    );
    const write = { requestId: id, endpointId: 1, clusterId: 0x0202, attributeId: 0 };
    for (const value of [3, true, 'x', null, { lift: true }, [1, 2]]) {
      expect(families.attributeWriteRequestSchema.safeParse({ ...write, value }).success).toBe(true);
    }
    expect(families.attributeWriteRequestSchema.safeParse(write).success).toBe(false);
    expect(families.attributeWriteRequestSchema.safeParse({ ...write, value: () => 1 }).success).toBe(false);
    expect(families.attributeWriteRequestSchema.safeParse({ ...write, value: 1, timed: true }).success).toBe(true);
    expect(families.attributeWriteRequestSchema.safeParse({ ...write, value: 1, extra: 1 }).success).toBe(false);
    expect(families.attributeWriteRequestSchema.safeParse({ ...write, value: 1, deadlineMs: 0 }).success).toBe(false);
  });

  it('routes attribute reads as a non-physical subscriptions operation with a bounded attribute list', () => {
    const found = findOperation('POST', '/v1/nodes/5/attributes/read');
    expect(found).toMatchObject({
      kind: 'match',
      match: { operation: { id: 'attributes.read', family: 'subscriptions' }, params: { nodeId: '5' } },
    });
    expect(OPERATIONS.find((operation) => operation.id === 'attributes.read')?.physical).toBeUndefined();
    const attribute = { clusterId: 6, attributeId: 0 };
    const request = { endpointId: 1, attributes: [attribute] };
    expect(families.attributeReadRequestSchema.safeParse(request).success).toBe(true);
    expect(families.attributeReadRequestSchema.safeParse({ ...request, attributes: [] }).success).toBe(false);
    expect(
      families.attributeReadRequestSchema.safeParse({ ...request, attributes: Array(17).fill(attribute) }).success,
    ).toBe(false);
    const answer = {
      fabricId: '1',
      nodeId: '5',
      endpointId: 1,
      observedAt: '2026-12-05T10:00:00.000Z',
      values: [{ ...attribute, value: true }],
    };
    expect(families.attributeReadResultSchema.safeParse(answer).success).toBe(true);
    expect(families.attributeReadResultSchema.safeParse({ ...answer, values: [attribute] }).success).toBe(false);
  });
});
