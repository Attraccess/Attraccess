import { randomUUID } from 'node:crypto';
import { SidecarRequestError, SidecarTimeoutError, SidecarUnavailableError } from '../client/errors';
import { emptyHealthRow } from '../devices/history-entries';
import type { HealthState } from '../devices/entities';
import { ADMIN, createHarness, endpoint, inventory, node, type Harness } from '../testing/devices-harness.test-utils';
import type { CommandRefusalReason } from '../../shared/profiles';
import { MATTER_AUDIT_DOMAIN } from '../connection/audit';
import type { ExecuteCommand } from './command.service';

const ON_OFF = 0x0006;
const LEVEL = 0x0008;

/** A dimmable plug on endpoint 1: On/Off with On, Off and Toggle, Level Control with MoveToLevelWithOnOff. */
function dimmer(onOffFeatures = 0, onOffCommands = [0, 1, 2]) {
  const part = endpoint(1, [ON_OFF, LEVEL]);
  part.clusters = part.clusters.map((cluster) =>
    cluster.clusterId === ON_OFF
      ? { ...cluster, featureMap: onOffFeatures, acceptedCommandIds: onOffCommands }
      : { ...cluster, acceptedCommandIds: [4] },
  );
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
function expectDeclared(entries: { details: Record<string, unknown> }[]) {
  const policy = MATTER_AUDIT_DOMAIN.actions.find((action) => action.action === 'matter.command_outcome');
  for (const { details } of entries) {
    for (const [field, value] of Object.entries(details)) {
      const rule = policy?.details?.[field];
      expect([field, typeof value]).toEqual([field, rule?.type]);
      if (rule?.oneOf) expect([field, rule.oneOf.includes(value as never)]).toEqual([field, true]);
      if (rule?.pattern) expect(String(value)).toMatch(new RegExp(`^(?:${rule.pattern})$`));
    }
  }
}

describe('Matter command service', () => {
  let h: Harness;
  let endpointRef: string;
  let nodeRef: string;
  /** What the device holds: the confirmation read answers with it. */
  let device: { on: boolean; level: number };
  let invoke: (options: Invoke) => unknown;
  let read: () => unknown;

  const sent = () => h.sidecar.requests.filter((operation) => operation === 'commands.invoke').length;
  const reads = () => h.sidecar.requests.filter((operation) => operation === 'attributes.read').length;

  const report = (clusterId: number, value: boolean | number, extra: { priming?: true } = {}) =>
    h.state.ingestReport({
      fabricId: '1',
      nodeId: '5',
      endpointId: 1,
      clusterId,
      attributeId: 0,
      value,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
      ...extra,
    });

  const health = async (state: HealthState) =>
    h.tables.nodeHealth.upsert(
      { ...emptyHealthRow(nodeRef, new Date().toISOString()), healthState: state },
      { conflictOn: ['nodeRef'] },
    );

  beforeEach(async () => {
    h = await createHarness();
    await h.reconcile(inventory('1', [node('5', { endpoints: [endpoint(0, [0x0028]), dimmer()] })]));
    endpointRef = (await h.one('endpoints', { endpointId: 1 })).id;
    nodeRef = (await h.liveNode('5')).id;
    await h.lifecycle.claim(nodeRef, {}, ADMIN);
    await health('reachable');
    device = { on: false, level: 10 };
    invoke = ({ body }) => answer(body.requestId, 'accepted');
    read = () => ({
      fabricId: '1',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [
        { clusterId: ON_OFF, attributeId: 0, value: device.on },
        { clusterId: LEVEL, attributeId: 0, value: device.level },
      ],
    });
    h.sidecar.handlers['commands.invoke'] = (options) => invoke(options as unknown as Invoke);
    h.sidecar.handlers['attributes.read'] = () => {
      const result = read() as { values: { clusterId: number }[] };
      const asked = (h.sidecar.bodies.at(-1)?.body as { attributes: { clusterId: number }[] }).attributes;
      return {
        ...result,
        values: result.values.filter((value) => asked.some((entry) => entry.clusterId === value.clusterId)),
      };
    };
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 20, readDeadlineMs: 1_000 };
    await h.commands.onModuleInit();
    h.audit.mockClear();
  });
  afterEach(async () => {
    // The host refuses an entry that breaks the declared policy, and the plugin only logs that: check every one here.
    expectDeclared(audited());
    h.commands.onModuleDestroy();
    await h.close();
  });

  const command = (profileCommandId: string, extra: Partial<ExecuteCommand> = {}): ExecuteCommand => ({
    commandId: randomUUID(),
    endpointRef,
    profileKey: profileCommandId === 'moveToLevelWithOnOff' ? 'dimmable' : 'onOff',
    profileCommandId,
    confirmed: true,
    actor: ADMIN,
    origin: 'direct',
    ...extra,
  });

  const waitForResult = async (commandId: string) => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      await h.commands.idle();
      const view = await h.commands.get(commandId);
      if (view?.result) return view;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('the command did not settle');
  };

  const audited = () =>
    (
      h.audit.mock.calls as unknown as [
        { action: string; outcome: string; principal: unknown; details: Record<string, unknown> },
      ][]
    )
      .map(([entry]) => entry)
      .filter((entry) => entry.action === 'matter.command_outcome');

  /** A command that stays accepted: the confirmation window is long. */
  const accepted = async (id = 'on') => {
    h.commands.timings = { ...h.commands.timings, confirmationWindowMs: 60_000 };
    return h.commands.execute(command(id));
  };

  describe('dispatch and outcomes', () => {
    it('answers accepted, then confirms from a live report, with the phases recorded separately', async () => {
      const input = command('on', { correlationId: '00000000-0000-4000-8000-00000000000A' });
      const view = await h.commands.execute(input);
      expect(view).toMatchObject({
        commandId: input.commandId,
        correlationId: '00000000-0000-4000-8000-00000000000a',
        phase: 'accepted',
        result: null,
        requestedValue: true,
        requestedBy: ADMIN.userId,
        reportedAt: null,
        uncertainActuation: false,
      });
      expect(view.acceptedAt).not.toBeNull();
      expect(h.sidecar.bodies.find((entry) => entry.operation === 'commands.invoke')?.body).toMatchObject({
        requestId: input.commandId,
        endpointId: 1,
        clusterId: ON_OFF,
        commandId: 1,
        payload: {},
        deadlineMs: 1_000,
      });
      await report(ON_OFF, true);
      expect(await h.commands.get(input.commandId)).toMatchObject({
        phase: 'settled',
        result: 'confirmed',
        reportedValue: true,
        uncertainActuation: false,
      });
      expect(audited()).toMatchObject([
        {
          outcome: 'attempted',
          operationId: input.commandId,
          principal: ADMIN,
          details: { outcome: 'requested', command: 'on', commandOrigin: 'direct', confirmed: true, clusterId: ON_OFF },
        },
        {
          outcome: 'succeeded',
          operationId: input.commandId,
          principal: { kind: 'system' },
          details: { outcome: 'confirmed', requestedBy: ADMIN.userId },
        },
      ]);
      await h.commands.idle();
      expect(sent()).toBe(1);
    });

    it('confirms at once when the new value was reported before the answer arrived', async () => {
      invoke = async ({ body }) => {
        await report(ON_OFF, true);
        return answer(body.requestId, 'accepted');
      };
      expect(await h.commands.execute(command('on'))).toMatchObject({ result: 'confirmed', reportedValue: true });
      expect(reads()).toBe(0);
    });

    it.each([
      ['confirmed', true],
      ['contradicted', false],
    ])('reads once after the window and ends %s, without sending again', async (result, on) => {
      device.on = on;
      const view = await h.commands.execute(command('on'));
      expect(await waitForResult(view.commandId)).toMatchObject({ result, reportedValue: on });
      expect(reads()).toBe(1);
      expect(sent()).toBe(1);
    });

    it('ends unconfirmed when the confirmation read fails', async () => {
      read = () => {
        throw new SidecarRequestError('unreachable', { code: 'device_unreachable' });
      };
      const view = await h.commands.execute(command('on'));
      expect(await waitForResult(view.commandId)).toMatchObject({ result: 'unconfirmed', uncertainActuation: true });
      expect(sent()).toBe(1);
    });

    it('asks a dimmer for a level, implies On, and judges the level by its final value', async () => {
      h.commands.timings = { ...h.commands.timings, confirmationWindowMs: 60_000 };
      const view = await h.commands.execute(command('moveToLevelWithOnOff', { args: { level: 200 } }));
      // An intermediate level of the transition decides nothing.
      await report(LEVEL, 120);
      expect(await h.commands.get(view.commandId)).toMatchObject({ result: null, requestedValue: 200 });
      const states = await h.state.read(endpointRef);
      expect(states.find((entry) => entry.stateKey === 'onOff.onOff')?.requested.value).toBe(true);
      await report(LEVEL, 200);
      expect(await h.commands.get(view.commandId)).toMatchObject({ result: 'confirmed', reportedValue: 200 });
      expect(reads()).toBe(0);
      expect(h.sidecar.bodies.find((entry) => entry.operation === 'commands.invoke')?.body).toMatchObject({
        clusterId: LEVEL,
        commandId: 4,
        payload: { level: 200, transitionTime: null, optionsMask: {}, optionsOverride: {} },
      });
    });

    it('counts a clamped level as contradicted', async () => {
      device = { on: true, level: 254 };
      const view = await h.commands.execute(command('moveToLevelWithOnOff', { args: { level: 1, transitionTime: 0 } }));
      expect(await waitForResult(view.commandId)).toMatchObject({ result: 'contradicted', reportedValue: 254 });
    });

    it('derives what Toggle requests from the fresh current value', async () => {
      await report(ON_OFF, true);
      expect(await h.commands.execute(command('toggle'))).toMatchObject({ requestedValue: false });
    });

    it.each([
      ['a device error', 'failed', 'BUSY', { result: 'rejected', rejectedStatus: 'BUSY' }],
      ['a provable non-send', 'failed', 'not_sent', { result: 'not_sent', rejectedStatus: null }],
      ['no answer from the device', 'uncertain', undefined, { result: 'uncertain', reason: 'timeout' }],
      ['an answer that says nothing', 'requested', undefined, { result: 'uncertain', reason: 'timeout' }],
    ])('ends %s without a confirmation', async (_case, outcome, failureCode, expected) => {
      invoke = ({ body }) => answer(body.requestId, outcome, failureCode);
      const view = await h.commands.execute(command('on'));
      expect(view).toMatchObject({ phase: 'settled', ...expected });
      expect(audited().map((entry) => entry.details.outcome)).toEqual(['requested', expected.result]);
      expect(sent()).toBe(1);
    });

    it.each([
      [
        'the request times out',
        new SidecarTimeoutError('late', { outcome: 'uncertain' }),
        { result: 'uncertain', reason: 'timeout', uncertainActuation: true },
      ],
      [
        'the connection drops before any answer',
        new SidecarUnavailableError('gone', { code: 'network', outcome: 'uncertain' }),
        { result: 'uncertain', reason: 'sidecar_lost_before_acceptance' },
      ],
      [
        'the sidecar fails without saying what it did',
        new SidecarRequestError('broken', { code: 'internal_error', status: 500 }),
        { result: 'uncertain', reason: 'sidecar_lost_before_acceptance' },
      ],
      [
        'the connection was never established',
        new SidecarUnavailableError('refused', { code: 'network' }),
        { result: 'not_sent', uncertainActuation: false },
      ],
      [
        'the sidecar refuses the request before handling it',
        new SidecarRequestError('old', { code: 'unsupported_capability', status: 501 }),
        { result: 'not_sent' },
      ],
    ])('never retries when %s', async (_case, error, expected) => {
      invoke = () => {
        throw error;
      };
      const view = await h.commands.execute(command('on'));
      expect(view).toMatchObject(expected);
      await new Promise((resolve) => setTimeout(resolve, 40));
      await h.commands.idle();
      expect(sent()).toBe(1);
      expect(reads()).toBe(0);
    });

    it('goes on to the confirmation when the answer is lost after the acceptance event', async () => {
      device.on = true;
      invoke = async ({ body }) => {
        await h.state.ingestOutcome({ ...answer(body.requestId, 'accepted'), nodeId: '5', endpointId: 1 } as never);
        throw new SidecarUnavailableError('gone', { code: 'network', outcome: 'uncertain' });
      };
      const view = await h.commands.execute(command('on'));
      expect(await waitForResult(view.commandId)).toMatchObject({ result: 'confirmed' });
      expect(sent()).toBe(1);
    });
  });

  describe('deduplication and races', () => {
    it('sends once for a repeated command ID and answers with the stored outcome', async () => {
      const input = command('off');
      const first = await h.commands.execute(input);
      // Even once the device is gone, the repeat reads the outcome instead of being refused.
      await health('unreachable');
      const again = await h.commands.execute({ ...input, commandId: input.commandId.toUpperCase() });
      expect(again).toEqual(await h.commands.get(first.commandId));
      expect(sent()).toBe(1);
      expect(await h.tables.commands.count()).toBe(1);
    });

    it('sends once for concurrent duplicates, and both hear the same outcome', async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      invoke = async ({ body }) => {
        await gate;
        return answer(body.requestId, 'failed', 'BUSY');
      };
      const input = command('off');
      const both = Promise.all([h.commands.execute(input), h.commands.execute(input)]);
      release();
      const [first, second] = await both;
      expect(first).toEqual(second);
      expect(first.result).toBe('rejected');
      expect(sent()).toBe(1);
    });

    it('records one dispatch when another process-level caller inserted the row first', async () => {
      const input = command('off');
      const original = h.state.claimRequest.bind(h.state);
      jest.spyOn(h.state, 'claimRequest').mockImplementationOnce(async (request, at, guard) => {
        await original(request, at, guard);
        return original(request, at, guard);
      });
      expect(await h.commands.execute(input)).toMatchObject({ commandId: input.commandId, result: null });
      expect(sent()).toBe(0);
    });

    it.each([
      ['another command', { profileCommandId: 'on' }],
      ['other arguments', { args: { level: 1 } }],
      ['deeply nested arguments', { args: { level: JSON.parse(`${'['.repeat(20_000)}${']'.repeat(20_000)}`) } }],
      ['another endpoint', { endpointRef: '00000000-0000-4000-8000-000000000000' }],
    ])('refuses the same command ID with %s', async (_case, change) => {
      const input = command('off');
      await h.commands.execute(input);
      await expect(h.commands.execute({ ...input, ...change })).rejects.toMatchObject({
        reason: 'command_id_conflict',
      });
      expect(sent()).toBe(1);
    });

    it('lets one of two different commands for the same state through', async () => {
      h.commands.timings = { ...h.commands.timings, confirmationWindowMs: 60_000 };
      const results = await Promise.allSettled([h.commands.execute(command('on')), h.commands.execute(command('off'))]);
      expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((entry) => entry.status === 'rejected')).toMatchObject({
        reason: { reason: 'command_in_flight' },
      });
      expect(await h.tables.commands.count()).toBe(1);
      expect(sent()).toBe(1);
    });

    it('holds On and Off back while a level is on its way, since the level implies On', async () => {
      h.commands.timings = { ...h.commands.timings, confirmationWindowMs: 60_000 };
      await h.commands.execute(command('moveToLevelWithOnOff', { args: { level: 20 } }));
      await expect(h.commands.execute(command('off'))).rejects.toMatchObject({ reason: 'command_in_flight' });
    });
  });

  describe('refusals before anything is sent', () => {
    const refused = async (reason: CommandRefusalReason, input: ExecuteCommand = command('on')) => {
      await expect(h.commands.execute(input)).rejects.toMatchObject({ reason });
      expect(sent()).toBe(0);
      expect(await h.tables.commands.count()).toBe(0);
      expect(audited()).toEqual([]);
    };

    it('does not know an endpoint, a device or a command', async () => {
      await refused('unknown_endpoint', command('on', { endpointRef: randomUUID() }));
      await refused('unknown_command', command('explode'));
      await refused('unknown_command', command('on', { profileKey: 'contact' }));
      await refused('unknown_command', command('on', { profileKey: '6' }));
      await h.tables.nodes.update({ id: nodeRef }, { removedAt: new Date().toISOString() });
      await refused('unknown_device');
    });

    it.each([
      ['a missing level', {}],
      ['a level above the maximum', { level: 255 }],
      ['a negative level', { level: -1 }],
      ['a fraction', { level: 1.5 }],
      ['text', { level: '10' }],
      ['an undeclared argument', { level: 1, clusterId: 6 }],
      ['a list', [1]],
    ])('refuses %s', async (_case, args) => {
      await refused('invalid_arguments', command('moveToLevelWithOnOff', { args }));
    });

    it('refuses an unclaimed device and a command the device does not offer', async () => {
      await h.tables.nodes.update({ id: nodeRef }, { lifecycleState: 'unclaimed' });
      await refused('not_claimed');
      await h.tables.nodes.update({ id: nodeRef }, { lifecycleState: 'claimed' });
      await h.tables.endpointClusters.update({ endpointRef, clusterId: ON_OFF }, { acceptedCommandIds: '[0]' });
      await refused('unsupported_feature');
    });

    it('refuses On on an off-only device, whose features exclude it', async () => {
      // Feature bit 2 of On/Off: OffOnly.
      await h.tables.endpointClusters.update({ endpointRef, clusterId: ON_OFF }, { featureMap: 4 });
      await refused('unsupported_feature');
      expect(await h.commands.execute(command('off'))).toMatchObject({ phase: 'accepted' });
    });

    it('checks in the fixed order', async () => {
      // Unclaimed and unreachable: the claim comes first.
      await h.tables.nodes.update({ id: nodeRef }, { lifecycleState: 'unclaimed' });
      await health('unreachable');
      await refused('not_claimed');
      // Stale and the sidecar gone: the device comes first.
      await h.tables.nodes.update({ id: nodeRef }, { lifecycleState: 'claimed' });
      await health('stale');
      h.sidecar.state = 'degraded';
      await refused('device_stale');
      // Arguments before everything about the device.
      await refused('invalid_arguments', command('moveToLevelWithOnOff', { args: { level: 999 } }));
    });

    it.each([
      ['unreachable', 'device_unreachable'],
      ['faulted', 'device_unreachable'],
      ['detached', 'device_unreachable'],
      ['unknown', 'device_unreachable'],
      ['stale', 'device_stale'],
    ] as const)('refuses a device whose health is %s', async (state, reason) => {
      await health(state);
      await refused(reason);
    });

    it('allows a sleeping device and an unknown bridged reachability, and refuses a reported false', async () => {
      await health('sleeping');
      await h.tables.endpoints.update({ id: endpointRef }, { bridged: true, bridgedReachable: false });
      await refused('device_unreachable');
      await h.tables.endpoints.update({ id: endpointRef }, { bridgedReachable: null });
      expect(await h.commands.execute(command('on'))).toMatchObject({ phase: 'accepted' });
    });

    it('says the sidecar is unavailable, also when its loss left the health unknown', async () => {
      await health('unknown');
      h.sidecar.state = 'degraded';
      await refused('sidecar_unavailable');
    });

    it('refuses a sidecar without the commands capability', async () => {
      h.sidecar.commandsAvailable = false;
      await refused('sidecar_incompatible');
    });

    it('asks to confirm switching power on, for direct commands only', async () => {
      for (const input of [
        command('on', { confirmed: false }),
        command('toggle', { confirmed: false }),
        command('moveToLevelWithOnOff', { confirmed: false, args: { level: 1 } }),
      ]) {
        await refused('confirmation_required', input);
      }
      const off = await h.commands.execute(command('off', { confirmed: false }));
      expect(off.confirmationGiven).toBe(false);
      await waitForResult(off.commandId);
      const zero = await h.commands.execute(command('moveToLevelWithOnOff', { confirmed: false, args: { level: 0 } }));
      await waitForResult(zero.commandId);
      expect(await h.commands.execute(command('on', { confirmed: false, origin: 'flow', actor: null }))).toMatchObject({
        origin: 'flow',
        requestedBy: null,
      });
    });

    it('refuses Toggle without a fresh current value', async () => {
      await refused('state_unknown', command('toggle'));
    });
  });

  describe('disconnects, late reports and restarts', () => {
    it('still sends a stored command when its request cannot be audited', async () => {
      jest.spyOn(h.commandAudit as never, 'record' as never).mockRejectedValueOnce(new Error('database busy') as never);
      const view = await h.commands.execute(command('off'));
      expect(view.phase).toBe('accepted');
      expect(sent()).toBe(1);
    });

    it('stores the device answer once more when storing it fails, and never takes it for a failed send', async () => {
      jest.spyOn(h.state, 'updateCommand').mockImplementationOnce(async () => {
        throw new Error('database busy');
      });
      invoke = ({ body }) => answer(body.requestId, 'failed', 'BUSY');
      expect(await h.commands.execute(command('off'))).toMatchObject({ result: 'rejected', rejectedStatus: 'BUSY' });
      expect(sent()).toBe(1);
    });

    it('follows an accepted command whose answer could not be stored at first', async () => {
      jest.spyOn(h.state, 'updateCommand').mockImplementationOnce(async () => {
        throw new Error('database busy');
      });
      invoke = async ({ body }) => {
        // The sidecar publishes the outcome event before it answers.
        await h.state.ingestOutcome({ ...answer(body.requestId, 'accepted'), nodeId: '5', endpointId: 1 } as never);
        return answer(body.requestId, 'accepted');
      };
      // Off on a device that is already off: no report comes, only the confirmation read settles it.
      const view = await h.commands.execute(command('off'));
      expect(await waitForResult(view.commandId)).toMatchObject({ result: 'confirmed' });
      expect(reads()).toBe(1);
      expect(sent()).toBe(1);
    });

    it('passes the error when the answer cannot be stored twice, without calling it a failed send', async () => {
      jest
        .spyOn(h.state, 'updateCommand')
        .mockRejectedValueOnce(new Error('database busy'))
        .mockRejectedValueOnce(new Error('database busy'));
      invoke = ({ body }) => answer(body.requestId, 'failed', 'BUSY');
      const input = command('off');
      await expect(h.commands.execute(input)).rejects.toThrow('database busy');
      expect((await h.commands.get(input.commandId))?.result).toBeNull();
      await h.state.ingestOutcome({
        ...answer(input.commandId, 'failed', 'BUSY'),
        nodeId: '5',
        endpointId: 1,
      } as never);
      expect(await h.commands.get(input.commandId)).toMatchObject({ result: 'rejected', rejectedStatus: 'BUSY' });
      expect(sent()).toBe(1);
    });

    it('ends accepted commands when the sidecar is lost, and keeps that result when the report comes late', async () => {
      const view = await accepted();
      h.sidecar.setState('degraded');
      await h.commands.idle();
      expect(await h.commands.get(view.commandId)).toMatchObject({
        result: 'sidecar_lost_after_acceptance',
        uncertainActuation: true,
        lateReport: null,
      });
      h.sidecar.setState('connected');
      // The snapshot of a reconciliation and a priming report only update the current value.
      await report(ON_OFF, true, { priming: true });
      expect((await h.commands.get(view.commandId))?.lateReport).toBeNull();
      await report(ON_OFF, false);
      expect((await h.commands.get(view.commandId))?.lateReport).toMatchObject({
        value: false,
        matchesRequested: false,
      });
      await report(ON_OFF, true);
      await report(ON_OFF, false);
      expect(await h.commands.get(view.commandId)).toMatchObject({
        result: 'sidecar_lost_after_acceptance',
        reportedAt: null,
        lateReport: { value: true, matchesRequested: true },
      });
      expect(sent()).toBe(1);
      expect(audited().map((entry) => [entry.details.outcome, entry.details.matchesRequested])).toEqual([
        ['requested', undefined],
        ['sidecar_lost_after_acceptance', undefined],
        ['sidecar_lost_after_acceptance', false],
        ['sidecar_lost_after_acceptance', true],
      ]);
    });

    it('ends at once when the sidecar is already gone at the acceptance', async () => {
      invoke = ({ body }) => {
        h.sidecar.state = 'degraded';
        return answer(body.requestId, 'accepted');
      };
      const view = await h.commands.execute(command('on'));
      expect(view.result).toBe('sidecar_lost_after_acceptance');
    });

    it('keeps an uncertain result whatever the sidecar says later', async () => {
      invoke = ({ body }) => answer(body.requestId, 'uncertain');
      const view = await h.commands.execute(command('on'));
      for (const outcome of ['accepted', 'failed']) {
        await h.state.ingestOutcome({
          ...answer(view.commandId, outcome, outcome === 'failed' ? 'FAILURE' : undefined),
          nodeId: '5',
          endpointId: 1,
        } as never);
      }
      const after = await h.commands.get(view.commandId);
      expect(after).toMatchObject({ result: 'uncertain', reason: 'timeout' });
      // The phases the late answers showed are recorded.
      expect(after?.acceptedAt).not.toBeNull();
      expect(after?.rejectedAt).not.toBeNull();
      expect(audited().map((entry) => entry.details.outcome)).toEqual(['requested', 'uncertain']);
    });

    it('closes what was pending before a restart and sends nothing again', async () => {
      const first = await accepted();
      const requested = randomUUID();
      await h.state.recordRequest({
        endpointRef,
        stateKey: 'levelControl.currentLevel',
        clusterId: LEVEL,
        commandId: 4,
        value: 5,
        requestedBy: 7,
        requestId: requested,
      });
      h.commands.onModuleDestroy();
      await h.commands.onModuleInit();
      expect(await h.commands.get(first.commandId)).toMatchObject({ result: 'unconfirmed' });
      expect(await h.commands.get(requested)).toMatchObject({ result: 'uncertain', reason: 'interrupted' });
      expect(sent()).toBe(1);
      expect(reads()).toBe(0);
    });
  });

  describe('read now', () => {
    it('reads the profile attributes from the device and applies them', async () => {
      device = { on: true, level: 42 };
      const view = await h.reads.read(endpointRef);
      expect(view.states.map((entry) => [entry.stateKey, entry.reported.value, entry.reported.source])).toEqual([
        ['levelControl.currentLevel', 42, 'read'],
        ['onOff.onOff', true, 'read'],
      ]);
      expect(view.capabilities.map((capability) => capability.key)).toEqual(
        expect.arrayContaining(['onOff', 'dimmable']),
      );
      expect(sent()).toBe(0);
    });

    it('runs one read per device at a time', async () => {
      const results = await Promise.allSettled([h.reads.read(endpointRef), h.reads.read(endpointRef)]);
      expect(results[1]).toMatchObject({ status: 'rejected', reason: { reason: 'read_in_flight' } });
      await expect(h.reads.read(endpointRef)).resolves.toMatchObject({ endpointRef });
    });

    it.each([
      [new SidecarRequestError('no', { code: 'unsupported_capability' }), 'sidecar_incompatible'],
      [new SidecarRequestError('no', { code: 'device_unreachable' }), 'device_unreachable'],
      [new SidecarTimeoutError('no'), 'timeout'],
      [new SidecarUnavailableError('no'), 'sidecar_unavailable'],
    ])('explains a failed read', async (error, reason) => {
      read = () => {
        throw error;
      };
      await expect(h.reads.read(endpointRef)).rejects.toMatchObject({ reason });
    });
  });
});
