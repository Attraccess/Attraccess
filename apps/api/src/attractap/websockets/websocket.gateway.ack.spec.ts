/* eslint-disable @typescript-eslint/no-explicit-any */
// An ACK resolves exactly the send it answers: the one with the echoed messageId.
import { registerAttractapGatewayFixture } from './websocket.gateway.attractap-gateway.test-fixture';
import { AttractapEventType } from './websocket.types';

describe('AttractapGateway ACK matching', () => {
  const fixture = registerAttractapGatewayFixture();
  const gateway = () => fixture.gateway as any;
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  /** Starts a wait and records whether it resolved or timed out. */
  const waitFor = (socket: unknown, type: AttractapEventType, messageId: number, timeoutMs = 500) => {
    const state = { resolved: false, timedOut: false };
    const done = gateway()
      .waitForClientResponse(socket, type, timeoutMs, messageId)
      .then(
        () => (state.resolved = true),
        () => (state.timedOut = true),
      );
    return { state, done };
  };

  it('resolves only the send whose messageId the ACK echoes', async () => {
    const socket = fixture.createMockSocket({ id: 'ack-a', readerId: 1 });
    const first = waitFor(socket, AttractapEventType.RESOURCE_LIST, 1);
    const second = waitFor(socket, AttractapEventType.RESOURCE_LIST, 2);
    await settle();

    await gateway().resolveClientResponseAwaiters(socket, AttractapEventType.RESOURCE_LIST, 2);
    await settle();

    expect(second.state.resolved).toBe(true);
    expect(first.state.resolved).toBe(false);
    await first.done;
    expect(first.state.timedOut).toBe(true);
  });

  it('never lets a late ACK of a timed-out send resolve the next one', async () => {
    const socket = fixture.createMockSocket({ id: 'ack-b', readerId: 1 });
    const stale = waitFor(socket, AttractapEventType.RESOURCE_LIST, 1, 20);
    await stale.done;
    expect(stale.state.timedOut).toBe(true);
    const current = waitFor(socket, AttractapEventType.RESOURCE_LIST, 2, 200);
    await settle();

    await gateway().resolveClientResponseAwaiters(socket, AttractapEventType.RESOURCE_LIST, 1);
    await current.done;

    expect(current.state.resolved).toBe(false);
    expect(current.state.timedOut).toBe(true);
  });

  it('resolves nothing with an ACK without messageId for ordinary messages', async () => {
    const socket = fixture.createMockSocket({ id: 'ack-c', readerId: 1 });
    const waiting = waitFor(socket, AttractapEventType.RESOURCE_LIST, 1, 200);
    await settle();

    await gateway().resolveClientResponseAwaiters(socket, AttractapEventType.RESOURCE_LIST, undefined);
    await waiting.done;

    expect(waiting.state.resolved).toBe(false);
  });

  it.each([AttractapEventType.READER_AUTHENTICATED, AttractapEventType.READER_FIRMWARE_UPDATE_REQUIRED])(
    'lets an ACK of %s without messageId (firmware before 2.29.3) resolve only the oldest send',
    async (type) => {
      const socket = fixture.createMockSocket({ id: `ack-d-${type}`, readerId: 1 });
      const oldest = waitFor(socket, type, 1, 200);
      const newer = waitFor(socket, type, 2, 200);
      await settle();

      await gateway().resolveClientResponseAwaiters(socket, type, undefined);
      await Promise.all([oldest.done, newer.done]);

      expect(oldest.state.resolved).toBe(true);
      expect(newer.state.resolved).toBe(false);
    },
  );

  it('never resolves a send of another reader', async () => {
    const socket = fixture.createMockSocket({ id: 'ack-e', readerId: 1 });
    const other = fixture.createMockSocket({ id: 'ack-f', readerId: 2 });
    const waiting = waitFor(socket, AttractapEventType.READER_AUTHENTICATED, 1, 200);
    await settle();

    await gateway().resolveClientResponseAwaiters(other, AttractapEventType.READER_AUTHENTICATED, 1);
    await gateway().resolveClientResponseAwaiters(other, AttractapEventType.READER_AUTHENTICATED, undefined);
    await waiting.done;

    expect(waiting.state.resolved).toBe(false);
  });
});
