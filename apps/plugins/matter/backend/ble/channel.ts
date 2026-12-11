import {
  BLE_ATTACH_TIMEOUT_MS,
  BLE_CHANNEL_PATH,
  MAX_BLE_CHANNEL_MESSAGE_BYTES,
  WIRE_VERSION,
  bleServerMessageSchema,
  decodeGattValue,
  encodeGattValue,
  type BleClientMessage,
  type BleServerMessage,
  type CarrierReason,
} from '@attraccess/matter-contract';
import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import type { ChannelTarget } from '../client/connection';
import { eventsUrl, parseEndpoint } from '../client/url';
import { CarrierFailure, FailedCarrier, type GattCarrier } from './carrier';

/** One session's link to the sidecar's BLE seam: open attaches the carrier, close drops it (the carrier's loss). */
export interface BleSidecarChannel {
  open(signal?: AbortSignal): Promise<void>;
  close(): void;
}

/** Builds the sidecar channel of a session; replaced in tests by an in-process sidecar seam. */
export type BleChannelFactory = (options: {
  target: ChannelTarget;
  sessionId: string;
  carrier: GattCarrier;
  onEnded: () => void;
}) => BleSidecarChannel;

export const webSocketBleChannels: BleChannelFactory = ({ target, sessionId, carrier, onEnded }) =>
  new BleChannel(target, sessionId, carrier, onEnded);

/** The sidecar accepts an attach only once its Bluetooth session waits for one; a start may still be racing it. */
const ATTACH_RETRY_MS = 500;

/**
 * One plugin↔sidecar BLE channel: attaches one commissioning session and answers its GATT requests through the given
 * carrier. Only BTP bytes travel; they are PASE-encrypted from the first Matter message on. Closing the channel is the
 * carrier's loss, and the sidecar ends the session (`interrupted` or `ble_disconnected`).
 */
export class BleChannel implements BleSidecarChannel {
  #socket: WebSocket | undefined;
  #send: ((message: BleClientMessage) => void) | undefined;
  #closed = false;
  #attached = false;
  /** The carrier that answers the sidecar; replaced by a failed one when the link is lost before the attach. */
  #carrier: GattCarrier;

  constructor(
    private readonly target: ChannelTarget,
    private readonly sessionId: string,
    carrier: GattCarrier,
    private readonly onEnded: () => void,
  ) {
    this.#carrier = carrier;
    carrier.onIndication((segment) => this.#send?.({ type: 'indication', value: encodeGattValue(segment) }));
    carrier.onLost((reason) => {
      // Before the attach, the sidecar's session still waits for a carrier: keep trying to attach, and answer its
      // first request with the real cause instead of leaving it to its attach timeout (`carrier_error`).
      if (!this.#attached) {
        this.#carrier = new FailedCarrier(reason);
        return;
      }
      this.#send?.({ type: 'lost', reason });
      this.end();
    });
  }

  /** Attaches, retrying while the sidecar's session is not waiting for a carrier yet. Resolves once attached. */
  async open(signal?: AbortSignal): Promise<void> {
    const deadline = Date.now() + BLE_ATTACH_TIMEOUT_MS;
    let lastReason: CarrierReason = 'carrier_error';
    while (!this.#closed && !signal?.aborted) {
      try {
        await this.attachOnce(signal);
        return;
      } catch (error) {
        lastReason = error instanceof CarrierFailure ? error.reason : 'carrier_error';
        if (lastReason !== 'carrier_error' && lastReason !== 'reader_busy') throw error;
        if (Date.now() >= deadline) break;
        await new Promise((resolve) => setTimeout(resolve, ATTACH_RETRY_MS));
      }
    }
    throw new CarrierFailure(signal?.aborted ? 'browser_gone' : lastReason);
  }

  close(): void {
    this.#closed = true;
    this.#socket?.close();
    this.#socket = undefined;
  }

  private attachOnce(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const correlationId = randomUUID();
      const socket = new WebSocket(eventsUrl(parseEndpoint(this.target.url), BLE_CHANNEL_PATH), {
        headers: this.target.headers(correlationId),
        ...this.target.tls,
        maxPayload: MAX_BLE_CHANNEL_MESSAGE_BYTES,
        followRedirects: false,
      });
      this.#socket = socket;
      let attached = false;
      const onAbort = () => {
        socket.terminate();
        reject(new CarrierFailure('browser_gone'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const send = (message: BleClientMessage) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
      };
      this.#send = send;

      socket.on('open', () => send({ type: 'attach', wireVersion: WIRE_VERSION, sessionId: this.sessionId }));
      socket.on('error', () => undefined);
      // Before the attach succeeded, a failure only ends this attempt: `open` tries again while the sidecar's session
      // is not waiting yet. Afterwards it ends the channel, which is the carrier's loss.
      const failAttempt = () => {
        signal?.removeEventListener('abort', onAbort);
        socket.terminate();
        reject(new CarrierFailure('carrier_error'));
      };
      const fail = () => (attached ? this.end() : failAttempt());
      socket.on('message', (data) => {
        const message = parse(data);
        if (!message || message.type === 'error') return fail();
        if (message.type === 'attached') {
          attached = true;
          this.#attached = true;
          signal?.removeEventListener('abort', onAbort);
          resolve();
          return;
        }
        if (message.type === 'release') return this.end();
        if (message.type === 'request') void this.serve(message.id, message.request, send);
      });
      socket.on('close', fail);
    });
  }

  private async serve(
    id: number,
    request: Extract<BleServerMessage, { type: 'request' }>['request'],
    send: (message: BleClientMessage) => void,
  ): Promise<void> {
    try {
      switch (request.op) {
        case 'connect': {
          const { mtu } = await this.#carrier.connect();
          send({ type: 'connected', id, mtu });
          return;
        }
        case 'write':
          await this.#carrier.write(decodeGattValue(request.value));
          send({ type: 'done', id });
          return;
        case 'read':
          send({ type: 'done', id, value: encodeGattValue(await this.#carrier.read()) });
          return;
        case 'disconnect':
          await this.#carrier.disconnect();
          send({ type: 'done', id });
          this.end();
          return;
      }
    } catch (error) {
      const reason = error instanceof CarrierFailure ? error.reason : 'carrier_error';
      send({ type: 'failed', id, reason });
      this.end();
    }
  }

  private end(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#send = undefined;
    this.#socket?.close();
    this.#socket = undefined;
    this.#carrier.disconnect().catch(() => undefined);
    this.onEnded();
  }
}

function parse(data: unknown): BleServerMessage | null {
  try {
    const parsed = bleServerMessageSchema.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
