// Direct commands through the plugin's HTTP API, end to end (ATT-1011): the real sidecar and matter.js controller, the
// plugin in a Nest host and a virtual matter.js light.
import { randomUUID } from 'node:crypto';
import { MATTER_AUDIT_DOMAIN } from '../backend/connection/audit';
import {
  Cleanup,
  commissioned,
  history,
  loopbackMdns,
  OPERATOR,
  reachable,
  TEST_PAA,
  until,
  type Json,
} from './commissioning.test-utils';

const COMMANDER = { 'x-test-permissions': 'matter.devices.read,matter.devices.command-direct' };

/** Every command entry keeps to the declared audit policy; the real host refuses an event that does not. */
function expectDeclared(entries: { details: Record<string, unknown> }[]) {
  const policy = MATTER_AUDIT_DOMAIN.actions.find((action) => action.action === 'matter.command_outcome');
  for (const { details } of entries) {
    for (const [field, value] of Object.entries(details)) {
      const rule = policy?.details?.[field];
      expect([field, typeof value]).toEqual([field, rule?.type]);
      if (rule?.oneOf) expect(rule.oneOf).toContain(value);
      if (rule?.pattern) expect(String(value)).toMatch(new RegExp(`^(?:${rule.pattern})$`));
    }
  }
}

describe('direct commands through the plugin API', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  it('switches the light, confirms each command, deduplicates, reads and audits', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, light.codes.qr);
    const detail = await reachable(stack, nodeId);
    const { endpointId } = detail.endpoints.find((entry: Json) =>
      entry.profiles.some((profile: Json) => profile.key === 'onOff'),
    );
    const endpoint = `/api/matter/nodes/${nodeId}/endpoints/${endpointId}`;
    const send = (command: string, extra: Json = {}, at = endpoint) =>
      stack
        .api()
        .post(`${at}/commands`)
        .set(COMMANDER)
        .send({ commandId: randomUUID(), profileKey: 'onOff', command, confirm: true, ...extra });
    const settled = (commandId: string) =>
      until(
        async () => {
          const view = (await stack.api().get(`/api/matter/commands/${commandId}`).set(COMMANDER).expect(200)).body;
          return view.result ? view : null;
        },
        30_000,
        `command ${commandId} to settle`,
      );

    const unconfirmed = await send('on', { confirm: false }).expect(409);
    expect(unconfirmed.body).toMatchObject({ result: 'refused', reason: 'confirmation_required' });
    await send('on', { clusterId: 6 }).expect(400);
    await stack.api().post(`${endpoint}/commands`).set(OPERATOR).send({}).expect(403);
    await send('on', {}, `/api/matter/nodes/1/endpoints/1`).expect(404);
    await send('on', {}, `/api/matter/nodes/${nodeId}/endpoints/99`).expect(404);
    expect(light.isOn()).toBe(false);

    const commandId = randomUUID();
    const on = await send('on', { commandId }).expect(200);
    expect(['accepted', 'settled']).toContain(on.body.phase);
    expect(await settled(commandId)).toMatchObject({ result: 'confirmed', reportedValue: true });
    expect(light.isOn()).toBe(true);

    const toggleId = randomUUID();
    await send('toggle', { commandId: toggleId }).expect(200);
    expect(await settled(toggleId)).toMatchObject({ result: 'confirmed', requestedValue: false });
    expect(light.isOn()).toBe(false);
    // The same command ID again: the stored outcome, and the light is not toggled back.
    const repeat = await send('toggle', { commandId: toggleId }).expect(200);
    expect(repeat.body.result).toBe('confirmed');
    expect(light.isOn()).toBe(false);
    await send('on', { commandId: toggleId }).expect(409);

    // Off while already off reports no change: the confirmation read settles it.
    const off = await send('off', { confirm: false }).expect(200);
    expect(await settled(off.body.commandId)).toMatchObject({ result: 'confirmed', reportedValue: false });

    const read = await stack.api().post(`${endpoint}/read`).set(COMMANDER).send({}).expect(200);
    expect(read.body.states).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stateKey: 'onOff.onOff', reported: expect.objectContaining({ value: false }) }),
      ]),
    );
    const state = await stack.api().get(`${endpoint}/state`).set(COMMANDER).expect(200);
    expect(state.body).toMatchObject({ nodeId, endpointId });

    const entries = stack.host.auditLog.entries.filter((entry) => entry.action === 'matter.command_outcome');
    expect(entries.map((entry) => entry.details.outcome)).toEqual([
      'requested',
      'confirmed',
      'requested',
      'confirmed',
      'requested',
      'confirmed',
    ]);
    expectDeclared(entries as unknown as { details: Record<string, unknown> }[]);
    // Each entry reads on its own: which device it was, as it was.
    for (const entry of entries) {
      expect(entry.details).toMatchObject({
        fabricId: stack.fabricId,
        nodeId,
        endpointId,
        uniqueId: 'virtual-1',
        nodeLabel: 'Virtual light',
        vendorName: 'Attraccess tests',
        productName: 'Virtual light',
        serialNumber: 'virtual-1',
      });
    }
    const shown = (await history(stack, nodeId)).items.filter((item: Json) => item.action === 'matter.command_outcome');
    expect(shown).toHaveLength(entries.length);
    expect(JSON.stringify(shown)).not.toContain('requestedBy');
    expect(stack.host.auditLog.rejected).toEqual([]);

    await stack.stopSidecar();
    await until(() => stack.host.service.connection.status().state !== 'connected', 30_000, 'the lost connection');
    const gone = await send('on').expect(503);
    expect(gone.body.reason).toBe('sidecar_unavailable');
  }, 240_000);
});
