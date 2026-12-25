import { JsonStateStore, WagoRuntime, hash, type Snapshot } from '../../runtime';
import {
  TestTransport,
  commands,
  createRuntimeFixture,
  desired,
  snapshot,
  validCommand,
} from '../../runtime.test-utils';

describe('WagoRuntime feedback verification', () => {
  let transport: TestTransport;

  let runtime: WagoRuntime;

  beforeEach(async () => {
    ({ transport, device, runtime } = await createRuntimeFixture());
  });

  it('rejects numeric digital readback instead of publishing a false boolean', async () => {
    const numericFeedbackDevice = {
      write: async () => undefined,
      read: async () => 1,
    };
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      store: new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`),
      transport: transport,
      device: numericFeedbackDevice,
    });
    await runtime.start();
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 1,
      contentHash: hash(snapshot),
      snapshot: snapshot,
    });
    await transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'set', value: true }));

    expect(transport.published.filter((message) => message.topic.endsWith('/state')).at(-1)).toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({
          outputs: {},
          readiness: expect.objectContaining({ hardwareAvailable: false }),
        }),
      }),
    );
  });

  it('excludes feedback for outputs removed from the active configuration', async () => {
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 1,
      contentHash: hash(snapshot),
      snapshot: snapshot,
    });
    await transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'set', value: true }));
    const noOutputs: Snapshot = { ...snapshot, logicalChannels: [] };
    await transport.send(commands, validCommand({ id: 'off-before-removal', value: false }));
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 2,
      contentHash: hash(noOutputs),
      snapshot: noOutputs,
    });

    expect(transport.published.filter((message) => message.topic.endsWith('/state')).at(-1)).toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({ outputs: {} }),
      }),
    );
  });
});
