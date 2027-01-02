import { validateSnapshot, type WagoConfigurationSnapshot } from './model';
import { editorMetadata, validateEditorSnapshot } from './editor';
import { availableDigitalTerminals, DIGITAL_TERMINALS, isEditableDigitalChannel } from './digital';
import { addDigitalChannel, emptyConfiguration, readMetadata } from '../../frontend/src/configuration/model';

describe('visual configuration editing', () => {
  const base: WagoConfigurationSnapshot = {
    version: 1,
    physicalPoints: [
      { id: 'point-in', hardwareProfile: '751-9301', channel: 4 },
      { id: 'point-out', hardwareProfile: '751-9301', channel: 0 },
      { id: 'point-extra-in', hardwareProfile: '751-9301', channel: 5 },
    ],
    logicalChannels: [
      {
        id: 'input',
        physicalPointId: 'point-in',
        profile: 'generic-monitored-input',
        capabilities: ['input'],
        disconnectPolicy: { mode: 'hold' },
      },
    ],
  };
  it('creates unique stable identities and keeps display names out of the runtime snapshot', () => {
    let sequence = 0;
    const nextId = () => String(++sequence);
    const input = addDigitalChannel(emptyConfiguration, 'input', nextId);
    const output = addDigitalChannel(input.snapshot, 'output', nextId);
    expect(output.snapshot.physicalPoints.map((point) => point.channel)).toEqual([4, 0]);
    expect(output.snapshot.logicalChannels.map((channel) => channel.id)).toEqual(['channel-2', 'channel-4']);
    const metadata = editorMetadata({ names: { 'channel-2': 'Door contact' }, presets: [] });
    expect(readMetadata(JSON.stringify({ editor: metadata }))).toEqual(metadata);
    expect(validateSnapshot(output.snapshot)).toEqual([]);
    expect(JSON.stringify(output.snapshot)).not.toContain('Door contact');
    expect(output.snapshot.logicalChannels[0].id).toBe(input.channel.id);
  });

  /** `base` with one more output on the free output terminal. */
  const withOutput = (
    extra: Partial<WagoConfigurationSnapshot['logicalChannels'][number]> = {},
  ): WagoConfigurationSnapshot => ({
    ...base,
    logicalChannels: [
      ...base.logicalChannels,
      {
        id: 'output',
        physicalPointId: 'point-out',
        profile: 'generic-digital-output',
        capabilities: ['output'],
        disconnectPolicy: { mode: 'immediate' },
        ...extra,
      },
    ],
  });

  it('requires distinct guard inputs and capability settings', () => {
    const value = withOutput({ capabilities: ['output', 'guard'], guard: { channelId: 'output', when: 'on' } });
    expect(validateEditorSnapshot(value)).toContainEqual(expect.objectContaining({ code: 'invalid_guard_channel' }));
    expect(() => editorMetadata({ names: { input: '' }, presets: [] })).toThrow('channel names');
  });

  it.each(DIGITAL_TERMINALS)('accepts $label only in its confirmed direction', (terminal) => {
    const created = addDigitalChannel(emptyConfiguration, terminal.direction, () => terminal.label);
    const value = { ...created.snapshot, physicalPoints: [{ ...created.point, channel: terminal.channel }] };
    expect(validateEditorSnapshot(value)).toEqual([]);
    const opposite = addDigitalChannel(
      emptyConfiguration,
      terminal.direction === 'input' ? 'output' : 'input',
      () => 'opposite',
    );
    expect(
      validateEditorSnapshot({
        ...opposite.snapshot,
        physicalPoints: [{ ...opposite.point, channel: terminal.channel }],
      }),
    ).toContainEqual(expect.objectContaining({ code: 'direction_mismatch' }));
  });

  it('enforces all four output and eight input terminals without overflowing into the other direction', () => {
    let value = emptyConfiguration;
    let id = 0;
    for (const direction of ['output', 'input'] as const) {
      const capacity = direction === 'output' ? 4 : 8;
      for (let index = 0; index < capacity; index++)
        value = addDigitalChannel(value, direction, () => String(++id)).snapshot;
      expect(availableDigitalTerminals(value, direction)).toEqual([]);
      expect(() => addDigitalChannel(value, direction)).toThrow(`All digital ${direction} terminals are assigned`);
    }
    expect(validateEditorSnapshot(value)).toEqual([]);
    expect(value.physicalPoints.map((point) => point.channel)).toEqual(
      DIGITAL_TERMINALS.map((terminal) => terminal.channel),
    );
  });

  it('rejects physical collisions, shared points and unsupported terminals', () => {
    const value = addDigitalChannel(emptyConfiguration, 'output', () => 'one').snapshot;
    expect(
      validateEditorSnapshot({
        ...value,
        physicalPoints: [...value.physicalPoints, { ...value.physicalPoints[0], id: 'duplicate' }],
      }),
    ).toContainEqual(expect.objectContaining({ code: 'duplicate_terminal' }));
    expect(
      validateEditorSnapshot({
        ...value,
        logicalChannels: [...value.logicalChannels, { ...value.logicalChannels[0], id: 'duplicate' }],
      }),
    ).toContainEqual(expect.objectContaining({ code: 'duplicate_assignment' }));
    expect(
      validateEditorSnapshot({ ...value, physicalPoints: [{ ...value.physicalPoints[0], channel: 12 }] }),
    ).toContainEqual(expect.objectContaining({ code: 'unsupported_terminal' }));
  });

  it.each([
    ['751-9301', 'select DO1–DO4 or DI1–DI8', 'DO1 requires an output channel'],
    [null, 'select DO1–DO4 or DI1–DI8', 'DO1 requires an output channel'],
    ['751-9402', 'select DIO1–DIO4 or DI1–DI8', 'DIO1 requires an output channel'],
  ])('names the terminals as printed on a %s', (model, unsupported, mismatch) => {
    const output = addDigitalChannel(emptyConfiguration, 'output', () => 'one');
    expect(
      validateEditorSnapshot({ ...output.snapshot, physicalPoints: [{ ...output.point, channel: 12 }] }, model),
    ).toContainEqual(expect.objectContaining({ code: 'unsupported_terminal', message: unsupported }));
    const input = addDigitalChannel(emptyConfiguration, 'input', () => 'two');
    expect(
      validateEditorSnapshot({ ...input.snapshot, physicalPoints: [{ ...input.point, channel: 0 }] }, model),
    ).toContainEqual(expect.objectContaining({ code: 'direction_mismatch', message: mismatch }));
  });

  it('keeps customized setup presets editable according to their actual capabilities', () => {
    const channel = { ...base.logicalChannels[0], profile: 'metered-switched-load' as const };
    expect(isEditableDigitalChannel(base, channel)).toBe(true);
  });

  it('preserves external points and does not expose them as digital channels', () => {
    const external = {
      ...base,
      physicalPoints: [{ id: 'external', hardwareProfile: '879-3000' as const, channel: 100 }],
      logicalChannels: [{ ...base.logicalChannels[0], physicalPointId: 'external' }],
    };
    expect(isEditableDigitalChannel(external, external.logicalChannels[0])).toBe(false);
    const created = addDigitalChannel(external, 'output', () => 'new');
    expect(created.snapshot.physicalPoints[0]).toEqual(external.physicalPoints[0]);
    expect(created.snapshot.logicalChannels[0]).toEqual(external.logicalChannels[0]);
    expect(validateEditorSnapshot(created.snapshot)).toEqual([]);
  });

  it('rejects guard references to another output', () => {
    const output = withOutput();
    const guarded: WagoConfigurationSnapshot = {
      ...output,
      logicalChannels: output.logicalChannels.map((channel) =>
        channel.id === 'input'
          ? {
              ...channel,
              capabilities: [...channel.capabilities, 'guard' as const],
              guard: { channelId: 'output', when: 'on' as const },
            }
          : channel,
      ),
    };
    expect(validateEditorSnapshot(guarded)).toContainEqual(expect.objectContaining({ code: 'invalid_guard_channel' }));
  });
});
