import { eventEnvelopeSchema, type EventEnvelope } from '@attraccess/matter-contract';
import { Logger, LogLevel } from '@matter/main';
import { DimmableLightDevice, OnOffLightDevice } from '@matter/main/devices';
import { OnOffServer } from '@matter/main/behaviors';
import { StatusResponseError, Status } from '@matter/main/types';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMatterPlatform, type MatterPlatform } from './matter-platform';
import { expectOk } from './testing/expect-ok';
import { http, REAL_CONTROLLER_DEADLINE_MS, startSidecar, validHeaders, type JsonBody } from './testing/harness';
import { freeUdpPort } from './testing/ports';
import { StorageOwner } from './testing/storage-owner';
import { commissionVirtualDevice, onlinePeer, startVirtualDevice, useLoopbackMdns } from './testing/virtual-device';

const ON_OFF = 0x0006;
const LEVEL_CONTROL = 0x0008;
const OFF = 0x00;
const ON = 0x01;
const TOGGLE = 0x02;
const MOVE_TO_LEVEL_WITH_ON_OFF = 0x04;

/** How the scripted light answers `on` and `off`, and how often it was asked. */
const script = { invokes: 0, offDelayMs: 0 };

class ScriptedOnOffServer extends OnOffServer {
  override async on() {
    script.invokes += 1;
    throw StatusResponseError.create(Status.Busy, 'busy');
  }
  override async off() {
    script.invokes += 1;
    await new Promise((resolve) => setTimeout(resolve, script.offDelayMs));
    await super.off();
  }
}

describe('commands and attribute reads (real matter.js controller and virtual light)', () => {
  let restoreMdns: () => void;
  beforeAll(() => {
    restoreMdns = useLoopbackMdns();
    Logger.level = LogLevel.ERROR;
  });
  afterAll(() => restoreMdns());

  const directories: string[] = [];
  const stoppers: (() => Promise<unknown>)[] = [];
  const tmp = () => {
    const directory = mkdtempSync(join(tmpdir(), 'matter-commands-'));
    directories.push(directory);
    return directory;
  };
  beforeEach(() => {
    script.invokes = 0;
    script.offDelayMs = 0;
  });
  afterEach(async () => {
    for (const stop of stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  async function setup(deviceType: typeof OnOffLightDevice) {
    let platform: MatterPlatform | undefined;
    const sidecar = await startSidecar(
      { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS },
      { loadPlatform: async (context) => (platform = await loadMatterPlatform(context)) },
    );
    stoppers.push(() => sidecar.stop());
    await StorageOwner.attach(sidecar.port);
    const events: EventEnvelope[] = [];
    sidecar.sidecar.stream.subscribe((event) => events.push(event));
    const call = (method: string, path: string, body?: unknown) =>
      http(sidecar.port, method, path, {
        headers: { ...validHeaders(), 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const device = await startVirtualDevice(tmp(), await freeUdpPort(), undefined, deviceType);
    stoppers.push(() => device.stop());
    expectOk(sidecar, await call('POST', '/v1/fabric', { label: 'Attraccess' }));
    const controller = platform?.fabric?.controller;
    if (!controller) throw new Error('the controller is not running');
    const nodeId = await commissionVirtualDevice(controller, device);
    await onlinePeer(controller, nodeId, 60_000);
    await waitFor(
      () =>
        events.find((event) => event.type === 'subscription.report' && (event.payload as JsonBody).subscriptionActive),
      'the subscription',
    );
    const invoke = (clusterId: number, commandId: number, extra: Record<string, unknown> = {}) =>
      call('POST', `/v1/nodes/${nodeId}/commands`, {
        requestId: randomUUID(),
        endpointId: 1,
        clusterId,
        commandId,
        payload: {},
        ...extra,
      });
    const outcomes = (requestId: string) =>
      events.filter((event) => event.type === 'command.outcome' && (event.payload as JsonBody).requestId === requestId);
    return { sidecar, call, device, nodeId, events, invoke, outcomes };
  }

  async function waitFor<T>(find: () => T | undefined, what: string, timeoutMs = 60_000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = find();
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  it('reports the commands family, invokes once per request ID and reads values from the device', async () => {
    const { call, device, nodeId, events, invoke, outcomes, sidecar } = await setup(OnOffLightDevice);
    const report = expectOk(sidecar, await call('GET', '/v1/capabilities'));
    expect(report.capabilities.find((entry: JsonBody) => entry.family === 'commands')).toMatchObject({
      available: true,
    });

    const requestId = randomUUID();
    const first = expectOk(sidecar, await invoke(ON_OFF, TOGGLE, { requestId }));
    expect(first).toMatchObject({ requestId, outcome: 'accepted', reportedAt: null });
    expect(first.acceptedAt).not.toBeNull();
    expect(device.isOn()).toBe(true);
    // The same request ID answers from the first invoke: the light is not toggled back.
    expect(expectOk(sidecar, await invoke(ON_OFF, TOGGLE, { requestId }))).toEqual(first);
    expect(device.isOn()).toBe(true);
    const published = outcomes(requestId);
    expect(published).toHaveLength(1);
    expect(published[0].payload).toMatchObject({
      nodeId,
      endpointId: 1,
      outcome: 'accepted',
      device: { uniqueId: 'virtual-1', productName: 'Virtual light' },
    });
    expect(eventEnvelopeSchema.safeParse(published[0]).success).toBe(true);

    const before = events.length;
    const read = expectOk(
      sidecar,
      await call('POST', `/v1/nodes/${nodeId}/attributes/read`, {
        endpointId: 1,
        attributes: [{ clusterId: ON_OFF, attributeId: 0 }],
      }),
    );
    expect(read.values).toEqual([{ clusterId: ON_OFF, attributeId: 0, value: true }]);
    expect(events.slice(before).find((event) => (event.payload as JsonBody).source === 'read')?.payload).toMatchObject({
      nodeId,
      endpointId: 1,
      clusterId: ON_OFF,
      attributeId: 0,
      value: true,
    });

    const secret = await call('POST', `/v1/nodes/${nodeId}/attributes/read`, {
      endpointId: 1,
      attributes: [{ clusterId: 0x001f, attributeId: 0 }],
    });
    expect(secret.status).toBe(400);
    const unknownNode = await call('POST', '/v1/nodes/999/attributes/read', {
      endpointId: 1,
      attributes: [{ clusterId: ON_OFF, attributeId: 0 }],
    });
    expect(unknownNode.status).toBe(404);

    // Provably never sent: no such node, endpoint, command or field.
    for (const attempt of [
      await invoke(ON_OFF, ON, { endpointId: 9 }),
      await invoke(LEVEL_CONTROL, MOVE_TO_LEVEL_WITH_ON_OFF),
      await invoke(ON_OFF, 0x7f),
      await call('POST', '/v1/nodes/999/commands', {
        requestId: randomUUID(),
        endpointId: 1,
        clusterId: ON_OFF,
        commandId: OFF,
      }),
    ]) {
      expect(attempt.body).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    }
    expect(device.isOn()).toBe(true);
  });

  it('sets the level of a dimmable light and reads it back', async () => {
    const { call, nodeId, invoke, sidecar } = await setup(DimmableLightDevice as unknown as typeof OnOffLightDevice);
    const result = expectOk(
      sidecar,
      await invoke(LEVEL_CONTROL, MOVE_TO_LEVEL_WITH_ON_OFF, {
        payload: { level: 120, transitionTime: 0, optionsMask: {}, optionsOverride: {} },
      }),
    );
    expect(result.outcome).toBe('accepted');
    const read = expectOk(
      sidecar,
      await call('POST', `/v1/nodes/${nodeId}/attributes/read`, {
        endpointId: 1,
        attributes: [
          { clusterId: LEVEL_CONTROL, attributeId: 0 },
          { clusterId: ON_OFF, attributeId: 0 },
        ],
      }),
    );
    expect(read.values).toEqual(
      expect.arrayContaining([
        { clusterId: LEVEL_CONTROL, attributeId: 0, value: 120 },
        { clusterId: ON_OFF, attributeId: 0, value: true },
      ]),
    );
  });

  it('answers a device error with its status and a late answer with uncertain first', async () => {
    const { invoke, outcomes, sidecar } = await setup(
      OnOffLightDevice.with(ScriptedOnOffServer.with('Lighting')) as unknown as typeof OnOffLightDevice,
    );
    const rejected = expectOk(sidecar, await invoke(ON_OFF, ON));
    expect(rejected).toMatchObject({ outcome: 'failed', failureCode: 'BUSY', acceptedAt: null });
    expect(script.invokes).toBe(1);

    script.offDelayMs = 3_000;
    const requestId = randomUUID();
    const late = expectOk(sidecar, await invoke(ON_OFF, OFF, { requestId, deadlineMs: 1_500 }));
    expect(late).toMatchObject({ outcome: 'uncertain', acceptedAt: null });
    // The answer that arrives afterwards is published, and a repeat of the request reads it without invoking again.
    await waitFor(
      () => outcomes(requestId).find((event) => (event.payload as JsonBody).outcome === 'accepted'),
      'the late acceptance',
    );
    expect(expectOk(sidecar, await invoke(ON_OFF, OFF, { requestId })).outcome).toBe('accepted');
    expect(script.invokes).toBe(2);
  });
});
