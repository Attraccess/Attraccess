import { BadRequestException, ConflictException } from '@nestjs/common';
import { BUILTIN_MODBUS_PROFILES, duplicateProfile } from '../modbus/model';
import { type WagoConfigurationSnapshot, canonicalSnapshot, configurationHash } from './configuration/model';
import { fixture, rollback, snapshot } from './configuration-editor.fixture.test-utils';

/** The fixture output with another disconnect value: a change that affects flows using it. */
const reconfigured: typeof snapshot = {
  ...snapshot,
  logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' } }],
};

async function publishReconfigured(service: ReturnType<typeof fixture>['service']) {
  await service.saveDraft(1, reconfigured);
  const review = await service.reviewDraft(1);
  await service.publishDraft(1, true, review.draft.reviewedHash ?? '');
}

describe('configuration editor service boundaries', () => {
  it('previews and applies local presets without saving or publishing', async () => {
    const { service, drafts, mqtt } = fixture();
    const application = { presetId: 'pulsed-lock-bank' as const, channelId: 'output', physicalPointId: 'point' };
    const preview = await service.previewPreset(1, application, snapshot);
    const result = await service.applyPreset(
      1,
      application,
      preview.diff.map((change) => change.path),
      preview.draftHash,
      snapshot,
    );
    expect(JSON.parse(result.snapshot).logicalChannels[0].pulse.durationMs).toBe(500);
    expect(drafts.writes()).toBe(0);
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('answers malformed draft and preset content with 400 or 409 and saves nothing', async () => {
    const { service, drafts } = fixture();
    const application = { presetId: 'pulsed-lock-bank' as const, channelId: 'output', physicalPointId: 'point' };
    const unknown = { ...application, presetId: 'unknown' as never };
    await expect(service.saveDraft(1, snapshot, null as never)).rejects.toThrow(BadRequestException);
    await expect(service.saveDraft(1, snapshot, { names: { a: 1 }, presets: [] } as never)).rejects.toThrow(
      BadRequestException,
    );
    // A submitted snapshot that is no configuration is refused, not replaced by the saved draft.
    await expect(service.applyPreset(1, application, [], 'hash', { foo: 1 } as never)).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.applyPreset(1, unknown, [], 'hash', snapshot)).rejects.toThrow(BadRequestException);
    await expect(service.applyPreset(1, application, [], 'stale', snapshot)).rejects.toThrow(ConflictException);
    expect(drafts.writes()).toBe(0);
    await service.saveDraft(1, snapshot);
    const { draftHash } = await service.previewPreset(1, application);
    const writes = drafts.writes();
    await expect(service.applyPreset(1, unknown, [], draftHash)).rejects.toThrow(BadRequestException);
    expect(drafts.writes()).toBe(writes);
  });

  it('audits persistent preset reapplication using saved editor provenance', async () => {
    const { service, audit, draft, mqtt } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const application = { presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' };
    const edited: WagoConfigurationSnapshot = {
      ...snapshot,
      logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' } }],
    };
    await service.saveDraft(1, edited, { names: {}, presets: [application] }, principal);
    audit.record.mockClear();
    const preview = await service.previewPreset(1, application);
    await service.applyPreset(
      1,
      application,
      preview.diff.map((change) => change.path),
      preview.draftHash,
      undefined,
      principal,
    );
    expect(JSON.parse(draft()!.snapshot).logicalChannels[0].disconnectPolicy).toEqual({ mode: 'immediate' });
    expect(draft()!.reviewedHash).toBeNull();
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.preset_reapplication', 'attempted'],
      ['wago.preset_reapplication', 'succeeded'],
    ]);
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('persists names only on explicit save and never includes them in published snapshots', async () => {
    const { service, mqtt, draft } = fixture();
    const metadata = { names: { output: 'Machine enable' }, presets: [] };
    await service.saveDraft(1, snapshot, metadata);
    expect(JSON.parse(draft()?.presetProvenance ?? 'null')?.editor).toEqual(metadata);
    expect(draft()?.snapshot).toBe(canonicalSnapshot(snapshot));
    await expect(service.publishDraft(1)).rejects.toThrow('review');
    await service.reviewDraft(1);
    await service.publishDraft(1);
    expect(JSON.parse(String(mqtt.publish.mock.calls[0][2])).snapshot).toEqual(snapshot);
    expect(mqtt.publish.mock.calls[0][2]).not.toContain('Machine enable');
  });

  it('includes editor metadata changes in reviews and rollback previews', async () => {
    const { service } = fixture();
    await service.saveDraft(1, snapshot, { names: { output: 'Original' }, presets: [] });
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, snapshot, { names: { output: 'Renamed' }, presets: [] });
    const review = await service.reviewDraft(1);

    expect(review.changed).toBe(true);
    expect(review.diff).toEqual([]);
    expect(review.metadataDiff).toEqual([{ path: '$.names.output', previous: 'Original', current: 'Renamed' }]);

    await service.publishDraft(1);
    const preview = await service.previewRevision(1, 1);
    expect(preview.diff).toEqual([]);
    expect(preview.metadataDiff).toEqual([{ path: '$.names.output', previous: 'Renamed', current: 'Original' }]);
  });

  it('restores historical names and preset provenance with a rollback', async () => {
    const { service, draft } = fixture();
    const metadata = { names: { output: 'Workshop light', point: 'Cabinet output' }, presets: [] };
    await service.saveDraft(1, snapshot, metadata);
    await service.reviewDraft(1);
    const original = await service.publishDraft(1);
    expect(JSON.parse(original.presetProvenance ?? 'null').editor).toEqual(metadata);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] }, { names: {}, presets: [] });
    await service.reviewDraft(1);
    await service.publishDraft(1, true);
    const restored = await rollback(service, 1, true);
    expect(restored.presetProvenance).toBe(original.presetProvenance);
    expect(draft()?.presetProvenance).toBe(original.presetProvenance);
  });

  it('requires force acknowledgement for impacts and creates rollback as a new immutable revision', async () => {
    const { service, revisions, mqtt, flowQuery } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    const original = { ...(await revisions.at(0)) };
    flowQuery.getMany.mockResolvedValue([
      {
        id: 'command-1',
        resourceId: 2,
        flowId: 5,
        flow: { name: 'Main flow' },
        type: 'output.device.control',
        data: { provider: 'wago', deviceId: '1', part: 'output' },
      },
    ]);
    const changed = { ...snapshot, logicalChannels: [] };
    await service.saveDraft(1, changed);
    expect((await service.reviewDraft(1)).impacts).toEqual([
      expect.objectContaining({
        channelId: 'output',
        references: [
          { nodeId: 'command-1', resourceId: 2, flowId: 5, flowName: null, nodeType: 'output.device.control' },
        ],
      }),
    ]);
    await expect(service.publishDraft(1)).rejects.toThrow('acknowledge');
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
    await service.publishDraft(1, true);
    const preview = await service.previewRevision(1, 1);
    expect(preview.revision.revision).toBe(1);
    expect(await revisions.count()).toBe(2);
    const restored = await rollback(service, 1, true);
    expect(restored.revision).toBe(3);
    expect(restored.contentHash).toBe(configurationHash(snapshot));
    expect(await revisions.at(0)).toEqual(original);
  });

  it('does not overwrite the draft when a rollback requires acknowledgement', async () => {
    const { service, draft } = fixture();
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    const before = { ...draft() };
    await expect(rollback(service, 1)).rejects.toThrow('acknowledge');
    expect(draft()).toEqual(before);
  });

  it('returns field validation errors for local edits without changing the saved draft', async () => {
    const { service, drafts } = fixture();
    const result = await service.validateDraft(1, { ...snapshot, physicalPoints: [] });
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ path: 'logicalChannels[0].physicalPointId' }));
    expect(drafts.writes()).toBe(0);
  });

  it('rejects publishing another editor’s reviewed draft with a stale review hash', async () => {
    const { service, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    const review = await service.reviewDraft(1);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    await service.reviewDraft(1);
    expect(review.draft.reviewedHash).toMatch(/^[a-f0-9]{64}$/);
    await expect(service.publishDraft(1, true, review.draft.reviewedHash ?? '')).rejects.toThrow('draft changed');
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('rejects stale rollback force confirmation before changing the draft or publishing', async () => {
    const { service, mqtt, draft } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    const preview = await service.previewRevision(1, 1);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    await service.reviewDraft(1);
    await service.publishDraft(1, true);
    const before = { ...draft() };
    await expect(
      service.rollback(
        1,
        1,
        true,
        preview.revision.contentHash,
        preview.current?.contentHash ?? null,
        preview.draftHash,
      ),
    ).rejects.toThrow('configuration changed');
    expect(draft()).toEqual(before);
    expect(mqtt.publish).toHaveBeenCalledTimes(2);
    await expect(
      service.rollback(
        1,
        1,
        true,
        'wrong-source',
        configurationHash({ ...snapshot, logicalChannels: [] }),
        preview.draftHash,
      ),
    ).rejects.toThrow('configuration changed');
  });

  it.each([null, undefined, '{}', '{"editor":null}'])(
    'clears newer editor provenance when rolling back historical metadata %s',
    async (historicalMetadata) => {
      const { service, draft, revisions, mqtt } = fixture();
      await service.saveDraft(1, snapshot);
      await service.reviewDraft(1);
      await service.publishDraft(1);
      await revisions.update(1, { presetProvenance: historicalMetadata ?? null });
      const historical = { ...(await revisions.at(0)) };
      await service.saveDraft(1, snapshot, {
        names: { output: 'Newer name' },
        presets: [{ presetId: 'generic-digital-output', channelId: 'output', physicalPointId: 'point' }],
      });
      const restored = await rollback(service, 1, true);
      expect(JSON.parse(restored.presetProvenance ?? '{}')).toEqual({ editor: { names: {}, presets: [] } });
      expect(draft()?.presetProvenance).toBe(restored.presetProvenance);
      expect(restored.contentHash).toBe(historical.contentHash);
      expect(await revisions.at(0)).toEqual(historical);
      expect(JSON.parse(String(mqtt.publish.mock.calls[1][2])).snapshot).toEqual(snapshot);
    },
  );

  it.each(['names', 'presets'] as const)(
    'rejects an earlier review after another editor changes only %s and reviews again',
    async (change) => {
      const { service, draft, mqtt } = fixture();
      await service.saveDraft(1, snapshot, { names: { output: 'Original' }, presets: [] });
      const first = await service.reviewDraft(1);
      const metadata = {
        names: { output: change === 'names' ? 'Renamed' : 'Original' },
        presets:
          change === 'presets'
            ? [{ presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' }]
            : [],
      };
      await service.saveDraft(1, snapshot, metadata);
      const second = await service.reviewDraft(1);
      expect(second.draft.snapshot).toBe(first.draft.snapshot);
      expect(second.draft.reviewedHash).not.toBe(first.draft.reviewedHash);
      expect(second.draft.reviewedHash).toBe(draft()?.reviewedHash);
      await expect(service.publishDraft(1, true, first.draft.reviewedHash ?? '')).rejects.toThrow('draft changed');
      expect(mqtt.publish).not.toHaveBeenCalled();
      const published = await service.publishDraft(1, true, second.draft.reviewedHash ?? '');
      expect(published.contentHash).toBe(configurationHash(snapshot));
      expect(published.contentHash).not.toBe(second.draft.reviewedHash);
      expect(JSON.parse(published.presetProvenance ?? '{}').editor).toEqual(metadata);
      expect(JSON.parse(String(mqtt.publish.mock.calls[0][2]))).toMatchObject({
        contentHash: configurationHash(snapshot),
        snapshot: snapshot,
      });
    },
  );

  it('requires a fresh review for previously stored snapshot-only review hashes', async () => {
    const { service, drafts, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await drafts.update({ reviewedHash: configurationHash(snapshot) });
    await expect(service.publishDraft(1, true)).rejects.toThrow('review the current');
    expect(mqtt.publish).not.toHaveBeenCalled();
    const review = await service.reviewDraft(1);
    await expect(service.publishDraft(1, true, review.draft.reviewedHash ?? '')).resolves.toMatchObject({
      contentHash: configurationHash(snapshot),
    });
  });

  it.each(['unchanged', 'name-only', 'unrelated-input'] as const)(
    'needs no acknowledgement for %s publication while command nodes stay valid',
    async (change) => {
      const { service, mqtt, flowQuery } = fixture();
      await service.saveDraft(1, snapshot);
      await service.reviewDraft(1);
      await service.publishDraft(1);
      flowQuery.getMany.mockResolvedValue([
        {
          id: 'command-1',
          resourceId: 2,
          type: 'output.device.control',
          data: { provider: 'wago', deviceId: '1', part: 'output' },
        },
      ]);
      const candidate: WagoConfigurationSnapshot =
        change === 'unrelated-input'
          ? {
              ...snapshot,
              physicalPoints: [
                ...snapshot.physicalPoints,
                { id: 'input-point', hardwareProfile: '751-9301', channel: 4 },
              ],
              logicalChannels: [
                ...snapshot.logicalChannels,
                {
                  id: 'input',
                  physicalPointId: 'input-point',
                  profile: 'generic-monitored-input',
                  capabilities: ['input'],
                  disconnectPolicy: { mode: 'hold' },
                },
              ],
            }
          : snapshot;
      await service.saveDraft(1, candidate, {
        names: { output: change === 'name-only' ? 'Renamed' : 'Output' },
        presets: [],
      });
      const review = await service.reviewDraft(1);
      expect(review.impacts).toEqual([]);
      expect((await service.previewRevision(1, 1)).impacts).toEqual(review.impacts);
      await service.publishDraft(1, false, review.draft.reviewedHash ?? '');
      expect(mqtt.publish).toHaveBeenCalledTimes(2);
    },
  );

  it('requires acknowledgement once a command node would start failing', async () => {
    const { service, mqtt, flowQuery } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    flowQuery.getMany.mockResolvedValue([
      {
        id: 'command-1',
        resourceId: 2,
        type: 'output.device.control',
        data: { provider: 'wago', deviceId: '1', part: 'output', action: 'set' },
      },
    ]);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    const review = await service.reviewDraft(1);
    expect(review.impacts).toEqual([
      expect.objectContaining({ channelId: 'output', message: expect.stringContaining('command nodes will fail') }),
    ]);
    await expect(service.publishDraft(1)).rejects.toThrow('acknowledge');
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
    await service.publishDraft(1, true, review.draft.reviewedHash ?? '');
    expect(mqtt.publish).toHaveBeenCalledTimes(2);
  });

  it('checks newly added command references at publication, not just at review', async () => {
    const { service, mqtt, flowQuery } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, reconfigured);
    const review = await service.reviewDraft(1);
    flowQuery.getMany.mockResolvedValue([
      {
        id: 'new-command',
        resourceId: 2,
        type: 'output.device.control',
        data: { provider: 'wago', deviceId: '1', part: 'output' },
      },
    ]);
    await expect(service.publishDraft(1, true, review.draft.reviewedHash ?? '')).rejects.toThrow('review');
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
  });

  it('does not authorize a failed review or bypass a failed lookup with force', async () => {
    const { service, draft, drafts, mqtt, flowQuery } = fixture();
    await service.saveDraft(1, snapshot);
    drafts.clear();
    flowQuery.getMany.mockRejectedValueOnce(new Error('flow lookup failed'));
    await expect(service.reviewDraft(1)).rejects.toThrow('flow lookup failed');
    expect(draft()?.reviewedHash).toBeNull();
    expect(drafts.writes()).toBe(0);
    await expect(service.publishDraft(1, true)).rejects.toThrow('review');
    await service.reviewDraft(1);
    flowQuery.getMany.mockRejectedValueOnce(new Error('flow lookup failed'));
    await expect(service.publishDraft(1, true)).rejects.toThrow('flow lookup failed');
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('holds the configuration lock while looking up review impacts', async () => {
    const { service, draft, flowQuery } = fixture();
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
    const review = service.reviewDraft(1);
    await lookup;
    const save = service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    expect(draft()?.reviewedHash).toBeNull();
    release([]);
    const reviewed = await review;
    await save;
    expect(reviewed.draft.snapshot).toBe(canonicalSnapshot(snapshot));
    expect(draft()?.reviewedHash).toBeNull();
    expect(JSON.parse(draft()?.snapshot ?? '{}').logicalChannels).toEqual([]);
  });

  it.each(['snapshot', 'metadata'] as const)(
    'rejects rollback after another editor changes draft %s',
    async (change) => {
      const { service, draft, mqtt } = fixture();
      await service.saveDraft(1, snapshot, { names: { output: 'Original' }, presets: [] });
      await service.reviewDraft(1);
      await service.publishDraft(1);
      const preview = await service.previewRevision(1, 1);
      await service.saveDraft(1, change === 'snapshot' ? { ...snapshot, logicalChannels: [] } : snapshot, {
        names: { output: change === 'metadata' ? 'Another editor' : 'Original' },
        presets: [],
      });
      const before = { ...draft() };
      await expect(
        service.rollback(
          1,
          1,
          true,
          preview.revision.contentHash,
          preview.current?.contentHash ?? null,
          preview.draftHash,
        ),
      ).rejects.toThrow('configuration changed');
      expect(draft()).toEqual(before);
      expect(mqtt.publish).toHaveBeenCalledTimes(1);
      await expect(
        service.rollback(1, 1, true, preview.revision.contentHash, preview.current?.contentHash ?? null),
      ).rejects.toThrow('configuration changed');
    },
  );

  it('validates historical snapshots before replacing the saved draft', async () => {
    const { service, draft, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    const historical = { ...snapshot, physicalPoints: [{ ...snapshot.physicalPoints[0], channel: 12 }] };
    await revisions.update(1, { snapshot: canonicalSnapshot(historical) });
    await revisions.update(1, { contentHash: configurationHash(historical) });
    const before = { ...draft() };
    await expect(rollback(service, 1, true)).rejects.toThrow('rollback configuration is invalid');
    expect(draft()).toEqual(before);
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
  });

  it('retains the replacement draft and pending revision when rollback delivery fails', async () => {
    const { service, draft, revisions, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    mqtt.publish.mockRejectedValueOnce(new Error('delivery failed'));
    await expect(rollback(service, 1, true)).rejects.toThrow('delivery failed');
    expect(draft()?.snapshot).toBe(canonicalSnapshot(snapshot));
    expect(await revisions.at(1)).toMatchObject({
      revision: 2,
      state: 'pending',
      snapshot: canonicalSnapshot(snapshot),
    });
  });

  it.each(['names', 'presets', 'unchanged'] as const)(
    'compares %s metadata when retrying pending publication',
    async (change) => {
      const { service, revisions, mqtt } = fixture();
      const metadata = { names: { output: 'Original' }, presets: [] };
      await service.saveDraft(1, snapshot, metadata);
      await service.reviewDraft(1);
      mqtt.publish.mockRejectedValueOnce(new Error('delivery failed'));
      await expect(service.publishDraft(1)).rejects.toThrow('delivery failed');
      const original = { ...(await revisions.at(0)) };
      const nextMetadata = {
        names: { output: change === 'names' ? 'Renamed' : 'Original' },
        presets:
          change === 'presets'
            ? [{ presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' }]
            : [],
      };
      await service.saveDraft(1, snapshot, nextMetadata);
      await service.reviewDraft(1);
      const published = await service.publishDraft(1);
      expect(published.revision).toBe(change === 'unchanged' ? 1 : 2);
      expect(JSON.parse(published.presetProvenance ?? '{}').editor).toEqual(nextMetadata);
      if (change !== 'unchanged') expect(await revisions.at(0)).toEqual(original);
    },
  );

  it('binds forced publication to the reviewed references, independent of query order', async () => {
    const { service, flowQuery, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, reconfigured);
    const node = (id: string) => ({
      id,
      resourceId: 2,
      type: 'output.device.control',
      data: { provider: 'wago', deviceId: '1', part: 'output' },
    });
    flowQuery.getMany.mockResolvedValue([node('one')]);
    const review = await service.reviewDraft(1);
    flowQuery.getMany.mockResolvedValue([node('one'), node('two')]);
    await expect(service.publishDraft(1, true, review.draft.reviewedHash!)).rejects.toThrow('review');
    expect(mqtt.publish).toHaveBeenCalledTimes(1);
    const refreshed = await service.reviewDraft(1);
    flowQuery.getMany.mockResolvedValue([node('two'), node('one')]);
    await expect(service.publishDraft(1, true, refreshed.draft.reviewedHash!)).resolves.toMatchObject({ revision: 2 });
  });

  it.each(['current revision', 'current metadata', 'source metadata', 'impact set'])(
    'rejects rollback when %s changes after preview without overwriting the draft',
    async (change) => {
      const { service, revisions, flowQuery, drafts, mqtt, draft } = fixture();
      await service.saveDraft(1, snapshot);
      await service.reviewDraft(1);
      await service.publishDraft(1);
      // Only a channel that differs between the two revisions has an impact set that can change.
      if (change === 'impact set') await publishReconfigured(service);
      const preview = await service.previewRevision(1, 1);
      const before = draft();
      const published = await revisions.first();
      if (change === 'current revision') await revisions.add({ ...published, revision: 2, id: undefined });
      else if (change === 'current metadata')
        await revisions.add({
          ...published,
          id: undefined,
          revision: 2,
          presetProvenance: JSON.stringify({ editor: { names: { output: 'Renamed' }, presets: [] } }),
        });
      else if (change === 'source metadata')
        await revisions.update(1, {
          presetProvenance: JSON.stringify({ editor: { names: { output: 'Source name' }, presets: [] } }),
        });
      else
        flowQuery.getMany.mockResolvedValue([
          {
            id: 'new',
            resourceId: 2,
            type: 'output.device.control',
            data: { provider: 'wago', deviceId: '1', part: 'output' },
          },
        ]);
      drafts.clear();
      mqtt.publish.mockClear();
      await expect(
        service.rollback(
          1,
          1,
          true,
          preview.revision.contentHash,
          preview.current?.contentHash ?? null,
          preview.draftHash,
        ),
      ).rejects.toThrow('preview');
      expect(drafts.writes()).toBe(0);
      expect(mqtt.publish).not.toHaveBeenCalled();
      expect(draft()).toEqual(before);
    },
  );

  it.each([2, 3])(
    'rejects dependencies added during rollback lookup %s instead of refreshing consent',
    async (changedLookup) => {
      const { service, flowQuery, mqtt, draft } = fixture();
      await service.saveDraft(1, snapshot);
      await service.reviewDraft(1);
      await service.publishDraft(1);
      await publishReconfigured(service);
      const node = (id: string) => ({
        id,
        resourceId: 2,
        type: 'output.device.control',
        data: { provider: 'wago', deviceId: '1', part: 'output' },
      });
      flowQuery.getMany.mockResolvedValue([node('a')]);
      const preview = await service.previewRevision(1, 1);
      const before = draft();
      let lookups = 0;
      flowQuery.getMany.mockImplementation(async () =>
        ++lookups >= changedLookup ? [node('a'), node('b')] : [node('a')],
      );
      mqtt.publish.mockClear();
      await expect(
        service.rollback(
          1,
          1,
          true,
          preview.revision.contentHash,
          preview.current?.contentHash ?? null,
          preview.draftHash,
        ),
      ).rejects.toThrow(/preview|review/);
      expect(mqtt.publish).not.toHaveBeenCalled();
      expect(draft()).toEqual(before);
    },
  );

  it('preserves a saved draft when rollback controller compatibility fails', async () => {
    const { service, mqtt, draft } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, { ...snapshot, logicalChannels: [] });
    const before = draft();
    const preview = await service.previewRevision(1, 1);
    const controller = {
      id: 1,
      mqttServerId: 1,
      trustState: 'claimed',
      capabilities: '["claim","heartbeat","configuration-v1"]',
    };
    Object.assign(service, {
      controllers: { get: jest.fn().mockResolvedValue({ ...controller, protocolVersion: '2.0.0' }) },
    });
    mqtt.publish.mockClear();
    await expect(
      service.rollback(
        1,
        1,
        true,
        preview.revision.contentHash,
        preview.current?.contentHash ?? null,
        preview.draftHash,
      ),
    ).rejects.toThrow('Cannot publish configuration');
    expect(draft()).toEqual(before);
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('does not audit reapplication of an untouched preset when adding an unrelated input', async () => {
    const { service, audit } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const metadata = {
      names: {},
      presets: [{ presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' }],
    };
    await service.saveDraft(1, snapshot, metadata, principal);
    audit.record.mockClear();
    await service.saveDraft(
      1,
      {
        ...snapshot,
        physicalPoints: [...snapshot.physicalPoints, { id: 'input-point', hardwareProfile: '751-9301', channel: 4 }],
        logicalChannels: [
          ...snapshot.logicalChannels,
          {
            id: 'input',
            physicalPointId: 'input-point',
            profile: 'generic-monitored-input',
            capabilities: ['input'],
            disconnectPolicy: { mode: 'hold' },
          },
        ],
      },
      metadata,
      principal,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([
    { impacts: 'without any impact', change: false, action: 'wago.publication' },
    { impacts: 'with confirmed impacts', change: true, action: 'wago.forced_publication' },
  ])('audits a publication requested with force $impacts as $action', async ({ change, action }) => {
    const { service, audit } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await service.saveDraft(1, change ? reconfigured : snapshot);
    const review = await service.reviewDraft(1);
    audit.record.mockClear();
    await service.publishDraft(1, true, review.draft.reviewedHash ?? '', principal);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      [action, 'attempted'],
      [action, 'succeeded'],
    ]);
  });

  it('audits validated publication and rollback once with the original revision result', async () => {
    const { service, audit, mqtt } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    await service.saveDraft(1, snapshot);
    await expect(service.publishDraft(1, true, 'stale', principal)).rejects.toThrow('review');
    expect(audit.record).not.toHaveBeenCalled();
    const review = await service.reviewDraft(1);
    const published = await service.publishDraft(1, true, review.draft.reviewedHash!, principal);
    expect(published.revision).toBe(1);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.publication', 'attempted'],
      ['wago.publication', 'succeeded'],
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(expect.objectContaining({ principal, details: { revision: 1 } }));
    const preview = await service.previewRevision(1, 1);
    audit.record.mockClear();
    mqtt.publish.mockRejectedValueOnce(new Error('transport unavailable'));
    await expect(
      service.rollback(
        1,
        1,
        true,
        preview.revision.contentHash,
        preview.current?.contentHash ?? null,
        preview.draftHash,
        principal,
      ),
    ).rejects.toThrow('transport unavailable');
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.rollback', 'attempted'],
      ['wago.rollback', 'failed'],
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ details: { sourceRevision: 1, revision: 2 } }),
    );
  });

  it('retains the allocated revision for failed publication and its retry', async () => {
    const { service, audit, mqtt } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    mqtt.publish.mockRejectedValue(new Error('private transport detail'));
    for (let attempt = 0; attempt < 2; attempt++) {
      await service.reviewDraft(1);
      await expect(service.publishDraft(1, false, undefined, principal)).rejects.toThrow('private transport detail');
      expect(audit.record).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: 'wago.publication',
          outcome: 'failed',
          details: { revision: 1 },
        }),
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

  it('audits explicit preset application and reapplication, never ordinary policy edits or save retries', async () => {
    const { service, audit } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const application = { presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' };
    const metadata = { names: { output: 'Output' }, presets: [application] };
    await service.previewPreset(1, application, snapshot);
    expect(audit.record).not.toHaveBeenCalled();
    await service.saveDraft(1, snapshot, metadata, principal);
    expect(audit.record.mock.calls.map(([event]) => event.action)).toEqual([
      'wago.preset_application',
      'wago.preset_application',
    ]);
    audit.record.mockClear();
    await service.saveDraft(1, snapshot, metadata, principal);
    expect(audit.record).not.toHaveBeenCalled();
    await service.saveDraft(
      1,
      {
        ...snapshot,
        logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' } }],
      },
      metadata,
      principal,
    );
    expect(audit.record).not.toHaveBeenCalled();
    const edited: WagoConfigurationSnapshot = {
      ...snapshot,
      logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' } }],
    };
    const preview = await service.previewPreset(1, application, edited);
    const reapplied = await service.applyPreset(
      1,
      application,
      preview.diff.map((change) => change.path),
      preview.draftHash,
      edited,
    );
    expect(audit.record).not.toHaveBeenCalled();
    // The mounted editor appends one occurrence only when Apply succeeds.
    const reappliedMetadata = { ...metadata, presets: [...metadata.presets, application] };
    await service.saveDraft(1, JSON.parse(reapplied.snapshot), reappliedMetadata, principal);
    expect(audit.record.mock.calls.map(([event]) => event.action)).toEqual([
      'wago.preset_reapplication',
      'wago.preset_reapplication',
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        details: {
          presetId: 'generic-digital-output',
          channelId: 'output',
          'before.physicalPointCount': 1,
          'before.logicalChannelCount': 1,
          'after.physicalPointCount': 1,
          'after.logicalChannelCount': 1,
        },
      }),
    );
    // Retrying the same save cannot audit the same intent again.
    await service.saveDraft(1, JSON.parse(reapplied.snapshot), reappliedMetadata, principal);
    expect(audit.record).toHaveBeenCalledTimes(2);
  });

  it('audits a deliberate no-change reapplication but not saving its unchanged provenance again', async () => {
    const { service, audit } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const application = { presetId: 'generic-digital-output' as const, channelId: 'output', physicalPointId: 'point' };
    await service.saveDraft(1, snapshot, { names: {}, presets: [application] }, principal);
    audit.record.mockClear();
    const metadata = { names: {}, presets: [application, application] };
    await service.saveDraft(1, snapshot, metadata, principal);
    await service.saveDraft(1, snapshot, metadata, principal);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.preset_reapplication', 'attempted'],
      ['wago.preset_reapplication', 'succeeded'],
    ]);
  });

  it('persists and audits acknowledgement of exactly the reviewed rejection once', async () => {
    const { service, revisions, audit, mqtt } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await revisions.update(1, {
      state: 'rejected',
      reportedAt: '2026-01-01T00:00:00.000Z',
      rejectionErrors: '[{"path":"$","message":"invalid"}]',
    });
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    const expected = {
      contentHash: (await revisions.at(0)).contentHash,
      reportedAt: (await revisions.at(0)).reportedAt!,
    };
    mqtt.publish.mockClear();
    const acknowledged = await service.acknowledgeRejection(1, 1, expected, principal);
    expect(acknowledged).toMatchObject({
      state: 'rejected',
      rejectionAcknowledgedBy: 7,
      rejectionAcknowledgedAt: expect.any(String),
    });
    expect(acknowledged.rejectionErrors).toEqual((await revisions.at(0)).rejectionErrors);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.rejection_acknowledgement', 'attempted'],
      ['wago.rejection_acknowledgement', 'succeeded'],
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(expect.objectContaining({ principal, details: { revision: 1 } }));
    await service.acknowledgeRejection(1, 1, expected, { ...principal, userId: 8 });
    expect((await revisions.at(0)).rejectionAcknowledgedBy).toBe(7);
    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it.each(['state', 'hash', 'report'])('rejects stale rejection acknowledgement after %s changes', async (change) => {
    const { service, revisions, audit } = fixture();
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    await revisions.update(1, { state: 'rejected', reportedAt: '2026-01-01T00:00:00.000Z' });
    const expected = {
      contentHash: (await revisions.at(0)).contentHash,
      reportedAt: (await revisions.at(0)).reportedAt!,
    };
    if (change === 'state') await revisions.update(1, { state: 'applied' });
    if (change === 'hash') expected.contentHash = 'stale';
    if (change === 'report') expected.reportedAt = 'stale';
    await expect(
      service.acknowledgeRejection(1, 1, expected, { userId: 7, authenticationMethod: 'session' }),
    ).rejects.toThrow('rejection changed');
    expect((await revisions.at(0)).rejectionAcknowledgedAt).toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('audits successful rollback with source and newly allocated revision exactly once', async () => {
    const { service, audit, revisions } = fixture();
    const principal = { userId: 7, authenticationMethod: 'session' as const };
    await service.saveDraft(1, snapshot);
    await service.reviewDraft(1);
    await service.publishDraft(1);
    const preview = await service.previewRevision(1, 1);
    const result = await service.rollback(
      1,
      1,
      true,
      preview.revision.contentHash,
      preview.current?.contentHash ?? null,
      preview.draftHash,
      principal,
    );
    expect(result.revision).toBe(2);
    expect((await revisions.at(0)).revision).toBe(1);
    expect(audit.record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['wago.rollback', 'attempted'],
      ['wago.rollback', 'succeeded'],
    ]);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ details: { sourceRevision: 1, revision: 2 } }),
    );
  });

  it('preserves visual names when the persisted preset endpoint changes an existing draft', async () => {
    const { service, draft } = fixture();
    await service.saveDraft(1, snapshot, { names: { output: 'Named output' }, presets: [] });
    const application = { presetId: 'pulsed-lock-bank' as const, channelId: 'output', physicalPointId: 'point' };
    const preview = await service.previewPreset(1, application);
    await service.applyPreset(
      1,
      application,
      preview.diff.map((change) => change.path),
      preview.draftHash,
    );
    expect(JSON.parse(draft()!.presetProvenance!).editor).toEqual({
      names: { output: 'Named output' },
      presets: [application],
    });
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
