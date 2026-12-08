import { SidecarRequestError, SidecarTimeoutError, SidecarUnavailableError } from '../client/errors';
import { MATTER_AUDIT_DOMAIN } from '../connection/audit';
import type { CommandRefusalReason } from '../../shared/profiles';
import {
  ADMIN,
  createMatterHarness,
  endpoint,
  health,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { MatterCommandAuditService } from './audit.service';
import type { ExecuteCommand } from './command.service';

const ON_OFF = 0x0006;
const LEVEL = 0x0008;

/** A dimmable plug on endpoint 1: On/Off with On, Off and Toggle, Level Control with MoveToLevelWithOnOff. */
function dimmer(onOffCommands = [0, 1, 2]) {
  const part = endpoint(1, [ON_OFF, LEVEL]);
  part.clusters = part.clusters.map((cluster) => ({
    ...cluster,
    acceptedCommandIds: cluster.clusterId === ON_OFF ? onOffCommands : [4],
  }));
  return part;
}

type Invoke = { body: { requestId: string; commandId: number; payload: Record<string, unknown> } };

const answer = (requestId: string, outcome: string, failureCode?: string) => ({
  requestId,
  outcome,
  acceptedAt: outcome === 'accepted' ? new Date().toISOString() : null,
  reportedAt: null,
  ...(failureCode ? { failureCode } : {}),
});

/** Every detail of every entry is declared for `matter.command_outcome`, with a value its rule allows. */
function expectDeclared(entries: { action: string; details: Record<string, unknown> }[]) {
  const policy = MATTER_AUDIT_DOMAIN.actions.find((action) => action.action === 'matter.command_outcome');
  for (const { details } of entries.filter((entry) => entry.action === 'matter.command_outcome')) {
    for (const [field, value] of Object.entries(details)) {
      const rule = policy?.details?.[field];
      expect([field, typeof value]).toEqual([field, rule?.type]);
      if (rule?.oneOf) expect([field, rule.oneOf.includes(value as never)]).toEqual([field, true]);
      if (rule?.pattern) expect(String(value)).toMatch(new RegExp(`^(?:${rule.pattern})$`));
    }
  }
}

const BRIDGED = {
  uniqueId: null,
  nodeLabel: null,
  vendorName: null,
  productName: null,
  serialNumber: null,
  reachable: null,
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('Matter command service', () => {
  let h: MatterHarness;
  /** What the device holds: the confirmation read answers with it. */
  let device: { on: boolean; level: number };
  let invoke: (options: Invoke) => unknown;
  let read: () => unknown;

  const sent = () => h.fake.sent('commands.invoke').length;

  const report = (clusterId: number, value: boolean | number) =>
    h.commands.report({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      clusterId,
      attributeId: 0,
      value,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    });

  const command = (extra: Partial<ExecuteCommand> = {}): ExecuteCommand => ({
    commandId: uuid(1),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'onOff',
    profileCommandId: 'on',
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
    ...extra,
  });

  const refusal = async (extra: Partial<ExecuteCommand>): Promise<CommandRefusalReason | undefined> =>
    h.commands.execute(command(extra)).then(
      () => undefined,
      (error: { reason: CommandRefusalReason }) => error.reason,
    );

  const outcomes = () => h.entries().map((entry) => [entry.details.outcome, entry.outcome]);

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), dimmer()] })];
    h.fake.attributes.set('5', [{ endpointId: 1, clusterId: ON_OFF, attributeId: 0, value: false }]);
    device = { on: false, level: 10 };
    invoke = ({ body }) => answer(body.requestId, 'accepted');
    read = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [
        { clusterId: ON_OFF, attributeId: 0, value: device.on },
        { clusterId: LEVEL, attributeId: 0, value: device.level },
      ],
    });
    h.fake.handlers['commands.invoke'] = (options) => invoke(options as unknown as Invoke);
    // Like the sidecar, the read answers only the attributes it was asked for.
    h.fake.handlers['attributes.read'] = ({ body }) => {
      const result = read() as { values: { clusterId: number }[] };
      const asked = (body as { attributes: { clusterId: number }[] }).attributes;
      return { ...result, values: result.values.filter((value) => asked.some((a) => a.clusterId === value.clusterId)) };
    };
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 20, readDeadlineMs: 1_000 };
  });
  afterEach(async () => {
    // The host refuses an entry that breaks the declared policy, and the plugin only logs that: check every one here.
    expectDeclared(h.entries());
    await h.close();
  });

  const settled = async (commandId = uuid(1)) => {
    for (let i = 0; i < 200 && h.commands.get(commandId)?.result === null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await h.commands.idle();
    }
    return h.commands.get(commandId);
  };

  it('answers accepted, then confirms from a live report, auditing the request and the result', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    const accepted = await h.commands.execute(command());
    expect(accepted).toMatchObject({ nodeId: '5', endpointId: 1, phase: 'accepted', result: null });
    await report(ON_OFF, true);
    expect(h.commands.get(uuid(1))).toMatchObject({ result: 'confirmed', reportedValue: true });
    expect(outcomes()).toEqual([
      ['requested', 'attempted'],
      ['confirmed', 'succeeded'],
    ]);
    expect(h.entries()[0].details).toMatchObject({
      nodeLabel: 'Plug 5',
      uniqueId: 'U-5',
      endpointId: 1,
      command: 'on',
      requestedBy: ADMIN.userId,
    });
    expect(h.entries()[1].principal).toEqual({ kind: 'system' });
    expect(h.entries()[1].operationId).toBe(uuid(1));
  });

  it('shows what was asked for on the live state, and stores nothing', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    await h.commands.execute(command());
    const view = await h.state.read('5', 1);
    expect(view.states[0]).toMatchObject({
      requested: { value: true, requestId: uuid(1) },
      command: { state: 'accepted' },
    });
    for (const table of Object.values(h.tables)) expect(await table.find()).toEqual([]);
  });

  it('confirms at once when the new value was reported before the answer arrived', async () => {
    invoke = async ({ body }) => {
      await report(ON_OFF, true);
      return answer(body.requestId, 'accepted');
    };
    expect(await h.commands.execute(command())).toMatchObject({ result: 'confirmed' });
  });

  it.each([
    [true, 'confirmed'],
    [false, 'contradicted'],
  ])('reads once after the window: device on=%s ends %s', async (on, result) => {
    device.on = on;
    await h.commands.execute(command());
    expect(await settled()).toMatchObject({ result });
    expect(h.fake.sent('attributes.read')).toHaveLength(1);
    expect(sent()).toBe(1);
  });

  it('ends unconfirmed when the confirmation read fails', async () => {
    read = () => {
      throw new SidecarRequestError('No.', { code: 'device_unreachable' });
    };
    await h.commands.execute(command());
    expect(await settled()).toMatchObject({ result: 'unconfirmed', uncertainActuation: true });
  });

  it.each([
    ['failed', 'UNSUPPORTED_COMMAND', 'rejected'],
    ['failed', 'not_sent', 'not_sent'],
    ['uncertain', undefined, 'uncertain'],
  ])('settles an answer of %s %s as %s and sends once', async (outcome, failureCode, result) => {
    invoke = ({ body }) => answer(body.requestId, outcome, failureCode);
    expect(await h.commands.execute(command())).toMatchObject({ result });
    expect(sent()).toBe(1);
  });

  it.each([
    [new SidecarTimeoutError('late'), 'uncertain'],
    [new SidecarUnavailableError('gone'), 'not_sent'],
  ])('never repeats a command whose answer failed (%s)', async (error, result) => {
    invoke = () => {
      throw error;
    };
    expect(await h.commands.execute(command())).toMatchObject({ result });
    expect(sent()).toBe(1);
  });

  it('keeps an uncertain result whatever is reported later, and records the late report', async () => {
    invoke = ({ body }) => answer(body.requestId, 'uncertain');
    await h.commands.execute(command());
    await report(ON_OFF, true);
    expect(h.commands.get(uuid(1))).toMatchObject({
      result: 'uncertain',
      lateReport: { value: true, matchesRequested: true },
    });
    expect(h.entries().at(-1)?.details).toMatchObject({ lateReport: true, matchesRequested: true });
  });

  it('ends accepted commands when the sidecar is lost, and keeps that result', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    await h.commands.execute(command());
    h.fake.setState('degraded');
    await h.commands.idle();
    expect(h.commands.get(uuid(1))).toMatchObject({ result: 'sidecar_lost_after_acceptance' });
  });

  it('gives open commands their last word when the plugin stops, and a new run knows nothing of them', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    await h.commands.execute(command());
    await h.commands.onModuleDestroy();
    expect(outcomes().at(-1)).toEqual(['unconfirmed', 'failed']);
    const next = createMatterHarness({ fake: h.fake, shared: h.shared });
    expect(next.commands.get(uuid(1))).toBeNull();
    expect(sent()).toBe(1);
    await next.close();
  });

  it('sends once for a repeated or concurrent command ID and refuses it for another command', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    const [first, second] = await Promise.all([h.commands.execute(command()), h.commands.execute(command())]);
    expect(second).toEqual(first);
    await h.commands.execute(command());
    expect(sent()).toBe(1);
    expect(await refusal({ profileCommandId: 'off' })).toBe('command_id_conflict');
  });

  it('lets one of two commands for the same state through', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    const results = await Promise.allSettled([
      h.commands.execute(command()),
      h.commands.execute(command({ commandId: uuid(2), profileCommandId: 'off' })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(sent()).toBe(1);
  });

  it('refuses, before anything is sent or audited, what it does not know or may not send', async () => {
    expect(await refusal({ nodeId: '99' })).toBe('unknown_device');
    expect(await refusal({ endpointId: 9 })).toBe('unknown_endpoint');
    expect(await refusal({ profileCommandId: 'explode' })).toBe('unknown_command');
    expect(await refusal({ args: { level: 'x' } })).toBe('invalid_arguments');
    expect(await refusal({ confirmed: false })).toBe('confirmation_required');
    h.fake.health.set('5', health('5', { state: 'unreachable' }));
    expect(await refusal({})).toBe('device_unreachable');
    h.fake.health.set('5', health('5', { state: 'stale' }));
    expect(await refusal({})).toBe('device_stale');
    h.fake.health.set('5', health('5'));
    h.fake.setState('degraded');
    expect(await refusal({})).toBe('sidecar_unavailable');
    expect(sent()).toBe(0);
    expect(h.actions()).toEqual([]);
  });

  it('refuses On on an off-only device, whose features exclude it', async () => {
    const part = dimmer();
    // Feature bit 2 of On/Off: OffOnly.
    part.clusters[0] = { ...part.clusters[0], featureMap: 4 };
    h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), part] })];
    expect(await refusal({})).toBe('unsupported_feature');
    expect(await h.commands.execute(command({ profileCommandId: 'off' }))).toMatchObject({ phase: 'accepted' });
  });

  it('checks the sidecar first (devices are read from it), then the arguments, then the health', async () => {
    h.fake.health.set('5', health('5', { state: 'stale' }));
    expect(
      await refusal({ profileKey: 'dimmable', profileCommandId: 'moveToLevelWithOnOff', args: { level: 999 } }),
    ).toBe('invalid_arguments');
    expect(await refusal({})).toBe('device_stale');
    h.fake.setState('degraded');
    expect(await refusal({})).toBe('sidecar_unavailable');
  });

  it('still sends a command when the audit log cannot take its request', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    jest.spyOn(h.context.audit as never, 'record' as never).mockRejectedValueOnce(new Error('database busy') as never);
    expect(await h.commands.execute(command())).toMatchObject({ phase: 'accepted' });
    expect(sent()).toBe(1);
  });

  it('ends a command as not sent when recording its request fails, so it does not block its part', async () => {
    h.commands.timings.confirmationWindowMs = 10_000;
    const requested = jest.spyOn(MatterCommandAuditService.prototype, 'requested');
    requested.mockRejectedValueOnce(new Error('snapshot failed'));
    await expect(h.commands.execute(command())).rejects.toThrow('snapshot failed');
    requested.mockRestore();
    expect(sent()).toBe(0);
    expect(h.commands.get(uuid(1))).toMatchObject({ phase: 'settled', result: 'not_sent' });
    // The next command of the same part is not held back as in flight.
    expect(await h.commands.execute(command({ commandId: uuid(2) }))).toMatchObject({ phase: 'accepted' });
    expect(sent()).toBe(1);
  });

  it('shows the status of a rejection that arrives after the command ended uncertain', async () => {
    invoke = ({ body }) => answer(body.requestId, 'uncertain');
    await h.commands.execute(command());
    await h.commands.sidecarOutcome({ ...answer(uuid(1), 'failed', 'BUSY'), nodeId: '5', endpointId: 1 } as never);
    expect(h.commands.get(uuid(1))).toMatchObject({ result: 'uncertain', rejectedStatus: 'BUSY' });
  });

  it('reads now from the device and applies the values', async () => {
    device.on = true;
    const view = await h.endpointReads.read('5', 1);
    expect(view).toMatchObject({ nodeId: '5', endpointId: 1 });
    expect(h.fake.sent('attributes.read')).toHaveLength(1);
    await expect(h.endpointReads.read('5', 9)).rejects.toMatchObject({ reason: 'unknown_endpoint' });
  });
  describe('safety', () => {
    const LEVEL_COMMAND = { profileKey: 'dimmable', profileCommandId: 'moveToLevelWithOnOff' } as const;
    const invokeBody = () => h.fake.sent('commands.invoke').at(-1)?.body;
    const reads = () => h.fake.sent('attributes.read').length;

    afterEach(() => jest.useRealTimers());

    it('refuses Toggle without a fresh current value, and derives what it requests from one', async () => {
      h.fake.attributes.set('5', []);
      expect(await refusal({ profileCommandId: 'toggle' })).toBe('state_unknown');
      h.fake.attributes.set('5', [{ endpointId: 1, clusterId: ON_OFF, attributeId: 0, value: null }]);
      expect(await refusal({ profileCommandId: 'toggle' })).toBe('state_unknown');
      expect(sent()).toBe(0);
      expect(h.actions()).toEqual([]);
      h.fake.attributes.set('5', [{ endpointId: 1, clusterId: ON_OFF, attributeId: 0, value: true }]);
      expect(await h.commands.execute(command({ profileCommandId: 'toggle' }))).toMatchObject({
        requestedValue: false,
      });
    });

    it('asks a dimmer for a level, implies On, and judges the level by its final value', async () => {
      h.commands.timings.confirmationWindowMs = 10_000;
      await h.commands.execute(command({ ...LEVEL_COMMAND, args: { level: 200 } }));
      expect(invokeBody()).toMatchObject({
        clusterId: LEVEL,
        commandId: 4,
        payload: { level: 200, transitionTime: null, optionsMask: {}, optionsOverride: {} },
      });
      // An intermediate level of the transition decides nothing.
      await report(LEVEL, 120);
      expect(h.commands.get(uuid(1))).toMatchObject({ result: null, requestedValue: 200 });
      // The On/Off state shows the On the level implies, not the level.
      const requested = Object.fromEntries(
        (await h.state.read('5', 1)).states.map((entry) => [entry.stateKey, entry.requested.value]),
      );
      expect(requested).toMatchObject({ 'onOff.onOff': true });
      await report(LEVEL, 200);
      expect(h.commands.get(uuid(1))).toMatchObject({ result: 'confirmed', reportedValue: 200 });
      expect(reads()).toBe(0);
    });

    it('holds On and Off back while a level is on its way, since the level implies On', async () => {
      h.commands.timings.confirmationWindowMs = 10_000;
      await h.commands.execute(command({ ...LEVEL_COMMAND, args: { level: 20 } }));
      expect(await refusal({ commandId: uuid(2), profileCommandId: 'off' })).toBe('command_in_flight');
      expect(await refusal({ commandId: uuid(3), profileCommandId: 'on' })).toBe('command_in_flight');
      expect(sent()).toBe(1);
    });

    it('holds a level back while On is on its way', async () => {
      h.commands.timings.confirmationWindowMs = 10_000;
      await h.commands.execute(command());
      expect(await refusal({ commandId: uuid(2), ...LEVEL_COMMAND, args: { level: 20 } })).toBe('command_in_flight');
    });

    it('counts a clamped level as contradicted', async () => {
      jest.useFakeTimers();
      device = { on: true, level: 254 };
      await h.commands.execute(command({ ...LEVEL_COMMAND, args: { level: 1, transitionTime: 0 } }));
      await jest.advanceTimersByTimeAsync(h.commands.timings.confirmationWindowMs);
      await h.commands.idle();
      expect(h.commands.get(uuid(1))).toMatchObject({ result: 'contradicted', reportedValue: 254 });
      expect(reads()).toBe(1);
      expect(outcomes().at(-1)).toEqual(['contradicted', 'failed']);
    });

    it('allows a sleeping device and an unknown bridged reachability, and refuses a reported false', async () => {
      const bridged = (reachable: boolean | null) => {
        const part = { ...dimmer(), bridged: { ...BRIDGED, reachable } };
        h.fake.nodes = [node('5', { endpoints: [endpoint(0, [0x0028]), part] })];
      };
      // Sent ones end at once, so none holds the next back.
      invoke = ({ body }) => answer(body.requestId, 'failed', 'BUSY');
      h.fake.health.set('5', health('5', { state: 'sleeping' }));
      bridged(false);
      expect(await refusal({})).toBe('device_unreachable');
      // A Reachable value the bridge reports now outweighs the one of its last inventory.
      h.fake.attributes.set('5', [
        { endpointId: 1, clusterId: ON_OFF, attributeId: 0, value: false },
        { endpointId: 1, clusterId: 0x0039, attributeId: 0x0011, value: true },
      ]);
      expect(await h.commands.execute(command({ commandId: uuid(2) }))).toMatchObject({ result: 'rejected' });
      h.fake.attributes.set('5', [{ endpointId: 1, clusterId: ON_OFF, attributeId: 0, value: false }]);
      bridged(null);
      expect(await h.commands.execute(command({ commandId: uuid(3) }))).toMatchObject({ result: 'rejected' });
      expect(sent()).toBe(2);
    });

    it('refuses a sidecar without the commands capability', async () => {
      h.fake.commandsAvailable = false;
      expect(await refusal({})).toBe('sidecar_incompatible');
      expect(sent()).toBe(0);
      expect(h.actions()).toEqual([]);
    });

    it('asks to confirm switching power on, for direct commands only', async () => {
      // Each command ends at once, so none holds the next back.
      invoke = ({ body }) => answer(body.requestId, 'failed', 'BUSY');
      expect(await refusal({ confirmed: false })).toBe('confirmation_required');
      expect(await refusal({ confirmed: false, profileCommandId: 'toggle' })).toBe('confirmation_required');
      expect(await refusal({ confirmed: false, ...LEVEL_COMMAND, args: { level: 1 } })).toBe('confirmation_required');
      expect(sent()).toBe(0);
      const off = await h.commands.execute(command({ commandId: uuid(2), confirmed: false, profileCommandId: 'off' }));
      expect(off).toMatchObject({ confirmationGiven: false, result: 'rejected' });
      const zero = { commandId: uuid(3), confirmed: false, ...LEVEL_COMMAND, args: { level: 0 } };
      expect(await h.commands.execute(command(zero))).toMatchObject({ result: 'rejected' });
      const flow = { commandId: uuid(4), confirmed: false, origin: 'flow' as const, actor: null };
      expect(await h.commands.execute(command(flow))).toMatchObject({ origin: 'flow', requestedBy: null });
      expect(sent()).toBe(3);
    });

    it('goes on to the confirmation when the answer is lost after the acceptance event', async () => {
      jest.useFakeTimers();
      device.on = true;
      invoke = async ({ body }) => {
        await h.commands.sidecarOutcome({ ...answer(body.requestId, 'accepted'), nodeId: '5', endpointId: 1 } as never);
        throw new SidecarUnavailableError('gone', { code: 'network', outcome: 'uncertain' });
      };
      expect(await h.commands.execute(command())).toMatchObject({ phase: 'accepted', result: null });
      await jest.advanceTimersByTimeAsync(h.commands.timings.confirmationWindowMs);
      await h.commands.idle();
      expect(h.commands.get(uuid(1))).toMatchObject({ result: 'confirmed', reportedValue: true });
      expect(reads()).toBe(1);
      expect(sent()).toBe(1);
    });

    it('runs one read per device at a time', async () => {
      h.fake.nodes.push(node('6', { endpoints: [endpoint(0, [0x0028]), dimmer()] }));
      const results = await Promise.allSettled([
        h.endpointReads.read('5', 1),
        h.endpointReads.read('5', 1),
        h.endpointReads.read('6', 1),
      ]);
      expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
      expect(results[1]).toMatchObject({ reason: { reason: 'read_in_flight' } });
      // A failed read frees the device as well.
      read = () => {
        throw new SidecarRequestError('No.', { code: 'device_unreachable' });
      };
      await expect(h.endpointReads.read('5', 1)).rejects.toMatchObject({ reason: 'device_unreachable' });
      read = () => ({ fabricId: '4242', nodeId: '5', endpointId: 1, observedAt: new Date().toISOString(), values: [] });
      await expect(h.endpointReads.read('5', 1)).resolves.toMatchObject({ nodeId: '5', endpointId: 1 });
      expect(sent()).toBe(0);
    });
  });
});
