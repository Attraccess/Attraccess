// Direct commands through the plugin's HTTP API, end to end (ATT-1011): the real sidecar and matter.js controller, the
// plugin in a Nest host and a virtual matter.js light.
import { randomUUID } from 'node:crypto';
import { MATTER_AUDIT_DOMAIN } from '../backend/connection/audit';
import {
  Cleanup,
  OPERATOR,
  TEST_PAA,
  commission,
  loopbackMdns,
  nodeDetail,
  until,
  type Json,
  type Stack,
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

  const send = (stack: Stack, endpointRef: string, command: string, extra: Json = {}) =>
    stack
      .api()
      .post(`/api/matter/endpoints/${endpointRef}/commands`)
      .set(COMMANDER)
      .send({ commandId: randomUUID(), profileKey: 'onOff', command, confirm: true, ...extra });

  const settled = (stack: Stack, commandId: string) =>
    until(
      async () => {
        const view = (await stack.api().get(`/api/matter/commands/${commandId}`).set(COMMANDER).expect(200)).body;
        return view.result ? view : null;
      },
      30_000,
      `command ${commandId} to settle`,
    );

  it('switches the light, confirms each command, deduplicates, reads and audits', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const session = await commission(stack, light.codes.qr);
    expect(session.state).toBe('succeeded');
    const detail = await nodeDetail(stack, session.nodeRecordId);
    const part = detail.endpoints.find((entry: Json) =>
      entry.profiles.some((profile: Json) => profile.key === 'onOff'),
    );
    await until(
      async () => (await nodeDetail(stack, session.nodeRecordId)).health.state === 'reachable',
      60_000,
      'the node to be reachable',
    );

    const unconfirmed = await send(stack, part.id, 'on', { confirm: false }).expect(409);
    expect(unconfirmed.body).toMatchObject({ result: 'refused', reason: 'confirmation_required' });
    await send(stack, part.id, 'on', { clusterId: 6 }).expect(400);
    await stack.api().post(`/api/matter/endpoints/${part.id}/commands`).set(OPERATOR).send({}).expect(403);
    expect(light.isOn()).toBe(false);

    const commandId = randomUUID();
    const on = await send(stack, part.id, 'on', { commandId }).expect(200);
    expect(['accepted', 'settled']).toContain(on.body.phase);
    expect(await settled(stack, commandId)).toMatchObject({ result: 'confirmed', reportedValue: true });
    expect(light.isOn()).toBe(true);

    const toggleId = randomUUID();
    await send(stack, part.id, 'toggle', { commandId: toggleId }).expect(200);
    expect(await settled(stack, toggleId)).toMatchObject({ result: 'confirmed', requestedValue: false });
    expect(light.isOn()).toBe(false);
    // The same command ID again: the stored outcome, and the light is not toggled back.
    const repeat = await send(stack, part.id, 'toggle', { commandId: toggleId }).expect(200);
    expect(repeat.body.result).toBe('confirmed');
    expect(light.isOn()).toBe(false);

    // Off while already off reports no change: the confirmation read settles it.
    const off = await send(stack, part.id, 'off', { confirm: false }).expect(200);
    expect(await settled(stack, off.body.commandId)).toMatchObject({ result: 'confirmed', reportedValue: false });

    const read = await stack.api().post(`/api/matter/endpoints/${part.id}/read`).set(COMMANDER).send({}).expect(200);
    expect(read.body.states).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stateKey: 'onOff.onOff', reported: expect.objectContaining({ value: false }) }),
      ]),
    );

    const entries = stack.host.audit.filter(
      (event) => (event as unknown as { action: string }).action === 'matter.command_outcome',
    ) as unknown as { details: Record<string, unknown> }[];
    expect(entries.map((entry) => entry.details.outcome)).toEqual([
      'requested',
      'confirmed',
      'requested',
      'confirmed',
      'requested',
      'confirmed',
    ]);
    expectDeclared(entries);

    await stack.stopSidecar();
    await until(() => stack.host.service.connection.status().state !== 'connected', 30_000, 'the lost connection');
    const gone = await send(stack, part.id, 'on').expect(503);
    expect(gone.body.reason).toBe('sidecar_unavailable');
  }, 240_000);
});
