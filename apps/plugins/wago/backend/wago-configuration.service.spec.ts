import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BUILTIN_MODBUS_PROFILES, duplicateProfile } from '../modbus/model';
import { type WagoConfigurationSnapshot, canonicalSnapshot, configurationHash } from './configuration/model';
import { fixture, snapshot } from './configuration-editor.fixture.test-utils';

const principal = { userId: 7, authenticationMethod: 'session' as const };
const removed: WagoConfigurationSnapshot = { ...snapshot, logicalChannels: [] };
const metadata = (name: string) => ({ names: { output: name }, presets: [] });
/** A node that switches the fixture output on, as the host's flow lookup returns it. */
const command = {
  id: 'command-1',
  resourceId: 2,
  flowId: 5,
  flow: { name: 'Main flow' },
  type: 'output.device.control',
  data: { provider: 'wago', deviceId: '1', part: 'output', action: 'set' },
};
/** A controller that runs `snapshot`, with a flow that switches its output. */
async function applied() {
  const setup = fixture();
  await setup.service.saveDraft(1, snapshot);
  await setup.service.applyDraft(1);
  setup.flowQuery.getMany.mockResolvedValue([command]);
  setup.mqtt.publish.mockClear();
  return setup;
}

describe('applying a configuration', () => {
  it('answers malformed editor content with 400 and saves nothing', async () => {
    const { service, drafts } = fixture();
    await expect(service.saveDraft(1, snapshot, null as never)).rejects.toThrow(BadRequestException);
    await expect(service.saveDraft(1, snapshot, { names: { a: 1 }, presets: [] } as never)).rejects.toThrow(
      BadRequestException,
    );
    expect(drafts.writes()).toBe(0);
  });

  it('publishes the saved draft at once, without its editor names', async () => {
    const { service, mqtt, draft } = fixture();
    await service.saveDraft(1, snapshot, metadata('Machine enable'));
    expect(JSON.parse(draft()?.presetProvenance ?? 'null')?.editor).toEqual(metadata('Machine enable'));
    expect(draft()?.snapshot).toBe(canonicalSnapshot(snapshot));
    await expect(service.applyDraft(1)).resolves.toMatchObject({ status: 'applied', revision: { revision: 1 } });
    expect(JSON.parse(String(mqtt.publish.mock.calls[0][2]))).toMatchObject({
      contentHash: configurationHash(snapshot),
      snapshot,
    });
    expect(mqtt.publish.mock.calls[0][2]).not.toContain('Machine enable');
  });

  it('has nothing to apply without a draft', async () => {
    await expect(fixture().service.applyDraft(1)).rejects.toThrow(NotFoundException);
  });

  it('returns the field errors of an invalid draft and publishes nothing, even forced', async () => {
    const { service, mqtt, revisions, audit } = fixture();
    await service.saveDraft(1, { ...snapshot, physicalPoints: [] });
    await expect(service.applyDraft(1, { force: true }, principal)).resolves.toMatchObject({
      status: 'invalid',
      errors: [expect.objectContaining({ path: 'logicalChannels[0].physicalPointId' })],
    });
    expect(mqtt.publish).not.toHaveBeenCalled();
    expect(await revisions.count()).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('asks before it breaks a flow, and applies once told to', async () => {
    const { service, mqtt, revisions } = await applied();
    await service.saveDraft(1, removed);
    await expect(service.applyDraft(1)).resolves.toEqual({
      status: 'confirm',
      impacts: [{ channelId: 'output', change: 'removed', flows: [{ resourceId: 2, flowId: 5, flowName: null }] }],
    });
    expect(mqtt.publish).not.toHaveBeenCalled();
    expect(await revisions.count()).toBe(1);
    await expect(service.applyDraft(1, { force: true })).resolves.toMatchObject({ status: 'applied' });
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nothing changed', snapshot, 'Output'],
    ['only a name changed', snapshot, 'Renamed'],
    [
      'the output still takes the command',
      { ...snapshot, logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' } }] },
      'Output',
    ],
  ] as const)('does not ask when %s', async (_case, next, name) => {
    const { service } = await applied();
    await service.saveDraft(1, next, metadata(name));
    await expect(service.applyDraft(1)).resolves.toMatchObject({ status: 'applied' });
  });

  it('compares with the last version the controller did not reject', async () => {
    const { service, revisions } = await applied();
    await service.saveDraft(1, removed);
    await service.applyDraft(1, { force: true });
    await revisions.update(2, { state: 'rejected' });
    await expect(service.applyDraft(1)).resolves.toMatchObject({ status: 'confirm' });
  });

  it('publishes nothing when the flows cannot be looked up, even forced', async () => {
    const { service, mqtt, flowQuery } = await applied();
    await service.saveDraft(1, removed);
    flowQuery.getMany.mockRejectedValueOnce(new Error('flow lookup failed'));
    await expect(service.applyDraft(1, { force: true })).rejects.toThrow('flow lookup failed');
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it.each(['snapshot', 'metadata'] as const)(
    'refuses to apply when another editor changed the draft %s',
    async (change) => {
      const { service, mqtt } = fixture();
      const mine = await service.saveDraft(1, snapshot, metadata('Mine'));
      await service.saveDraft(
        1,
        change === 'snapshot' ? removed : snapshot,
        metadata(change === 'metadata' ? 'Theirs' : 'Mine'),
      );
      await expect(service.applyDraft(1, { force: true, expectedDraft: mine })).rejects.toThrow('Saved draft changed');
      expect(mqtt.publish).not.toHaveBeenCalled();
    },
  );

  it('holds the configuration lock while looking up the flows', async () => {
    const { service, draft, flowQuery } = await applied();
    await service.saveDraft(1, snapshot);
    let release!: (nodes: never[]) => void;
    let entered!: () => void;
    const lookup = new Promise<void>((resolve) => {
      entered = resolve;
    });
    flowQuery.getMany.mockImplementationOnce(() => {
      entered();
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    const apply = service.applyDraft(1);
    await lookup;
    const save = service.saveDraft(1, removed);
    expect(draft()?.snapshot).toBe(canonicalSnapshot(snapshot));
    release([]);
    await apply;
    await save;
    expect(draft()?.snapshot).toBe(canonicalSnapshot(removed));
  });

  it.each(['names', 'unchanged'] as const)('retries a pending delivery with %s metadata', async (change) => {
    const { service, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot, metadata('Original'));
    mqtt.publish.mockRejectedValueOnce(new Error('delivery failed'));
    await expect(service.applyDraft(1)).rejects.toThrow('delivery failed');
    const original = { ...(await revisions.at(0)) };
    await service.saveDraft(1, snapshot, metadata(change === 'names' ? 'Renamed' : 'Original'));
    await expect(service.applyDraft(1)).resolves.toMatchObject({
      revision: { revision: change === 'unchanged' ? 1 : 2 },
    });
    if (change === 'names') expect(await revisions.at(0)).toEqual(original);
  });
});

describe('restoring an earlier version', () => {
  it('loads its configuration and names into the draft without publishing', async () => {
    const { service, mqtt, draft, revisions, audit } = fixture();
    await service.saveDraft(1, snapshot, metadata('Workshop light'));
    await service.applyDraft(1);
    const original = { ...(await revisions.at(0)) };
    await service.saveDraft(1, removed, { names: {}, presets: [] });
    await service.applyDraft(1);
    mqtt.publish.mockClear();
    const restored = await service.restoreRevision(1, 1);
    expect(restored).toMatchObject({ snapshot: original.snapshot, presetProvenance: original.presetProvenance });
    expect(draft()).toEqual(restored);
    expect(await revisions.count()).toBe(2);
    expect(mqtt.publish).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    await expect(service.applyDraft(1)).resolves.toMatchObject({ revision: { revision: 3 } });
    expect(await revisions.at(0)).toEqual(original);
  });

  it('drops newer names when the version had none', async () => {
    const { service, draft, revisions } = fixture();
    await service.saveDraft(1, snapshot);
    await service.applyDraft(1);
    await revisions.update(1, { presetProvenance: null });
    await service.saveDraft(1, snapshot, metadata('Newer name'));
    await service.restoreRevision(1, 1);
    expect(draft()?.presetProvenance ?? null).toBeNull();
  });

  it('answers 404 for a version that does not exist', async () => {
    await expect(fixture().service.restoreRevision(1, 9)).rejects.toThrow(NotFoundException);
  });
});

describe('configuration audit', () => {
  it.each([
    { impacts: 'without any impact', next: snapshot, action: 'wago.publication' },
    { impacts: 'over confirmed impacts', next: removed, action: 'wago.forced_publication' },
  ])('records a forced apply $impacts as $action', async ({ next, action }) => {
    const { service, audit } = await applied();
    await service.saveDraft(1, next);
    audit.record.mockClear();
    await service.applyDraft(1, { force: true }, principal);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      [action, 'attempted'],
      [action, 'succeeded'],
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(expect.objectContaining({ principal, details: { revision: 2 } }));
  });

  it('retains the allocated revision for a failed delivery and its retry', async () => {
    const { service, audit, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    mqtt.publish.mockRejectedValue(new Error('private transport detail'));
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(service.applyDraft(1, {}, principal)).rejects.toThrow('private transport detail');
      expect(audit.record).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: 'wago.publication', outcome: 'failed', details: { revision: 1 } }),
      );
    }
    expect(audit.record.mock.calls.map(([event]) => event.outcome)).toEqual([
      'attempted',
      'failed',
      'attempted',
      'failed',
    ]);
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('private transport detail');
  });

  it('audits validated profile persistence using only the saved profile identity and counts', async () => {
    const { service, audit } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const profile = duplicateProfile(BUILTIN_MODBUS_PROFILES[0], 'custom-profile');
    const candidate = { ...snapshot, modbus: { connections: [], devices: [], profiles: [profile] } };
    await service.saveDraft(1, candidate, undefined, principal);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'wago.profile_creation',
        outcome: 'succeeded',
        details: {
          profileId: 'custom-profile',
          profileVersion: 1,
          'before.physicalPointCount': 0,
          'before.logicalChannelCount': 0,
          'after.physicalPointCount': 1,
          'after.logicalChannelCount': 1,
        },
      }),
    );
    audit.record.mockClear();
    await service.saveDraft(1, candidate, undefined, principal);
    expect(audit.record).not.toHaveBeenCalled();
    profile.measurements[0].scale++;
    await service.saveDraft(1, candidate, undefined, principal);
    expect(audit.record.mock.calls.map(([event]) => event.action)).toEqual([
      'wago.profile_change',
      'wago.profile_change',
    ]);
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('measurements');
  });
});
