// The sidecar's end of the BLE carrier channel (`BLE_CHANNEL_PATH`): the plugin attaches one Bluetooth commissioning
// session per connection and answers its GATT requests. Closing the connection is the carrier's loss.
import {
  bleClientMessageSchema,
  BLE_ATTACH_TIMEOUT_MS,
  buildError,
  CLOSE_CODES,
  MAX_BLE_CHANNEL_MESSAGE_BYTES,
  type BleClientMessage,
  type BleServerMessage,
  type ErrorCode,
} from '@attraccess/matter-contract';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { versionedRefusal, type RunningReleases } from '../admission';
import { ApiError } from '../api-error';
import { UNAUTHORIZED_MESSAGE, type TokenAuthenticator } from '../auth';
import type { SidecarConfig } from '../config';
import { checkLocalAccess, correlationIdFrom, rejectUpgrade, type ErrorReply } from '../http-utils';
import type { Logger } from '../logger';
import { SocketGattCarrier } from './socket-carrier';

const HEARTBEAT_MS = 5_000;
/** A connection must attach within this long. */
const ATTACH_WAIT_MS = 10_000;
/** Bluetooth sessions run one at a time; a few spare connections cover a plugin that reconnects. */
const MAX_CONNECTIONS = 4;

/** What the channel needs from commissioning: hand over the carrier of a waiting Bluetooth session. */
export type CarrierAttachTarget = {
  /**
   * Gives the session its carrier. Returns the function the sidecar calls when the session no longer needs it.
   * Throws `not_found` for an unknown session and `busy` for one that is not waiting for a carrier.
   */
  attachCarrier(sessionId: string, carrier: SocketGattCarrier, release: () => void): void;
};

export type BleCarrierChannelOptions = {
  config: SidecarConfig;
  running: RunningReleases;
  logger: Logger;
  auth: TokenAuthenticator;
  isDraining: () => boolean;
  target: () => CarrierAttachTarget | null;
  heartbeatMs?: number;
};

export class BleCarrierChannel {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: MAX_BLE_CHANNEL_MESSAGE_BYTES });
  private readonly sockets = new Set<WebSocket>();

  constructor(private readonly options: BleCarrierChannelOptions) {}

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, remoteAddress?: string): void {
    socket.on('error', () => socket.destroy());
    const correlationId = correlationIdFrom(req.headers);
    const refusal = this.refusal(req, remoteAddress);
    if (refusal) return rejectUpgrade(socket, refusal, correlationId);
    this.server.handleUpgrade(req, socket, head, (ws) => this.accept(ws, correlationId));
  }

  /** Same order as every other request; Wi-Fi traffic of the session follows, so the same transport rule as secrets. */
  private refusal(req: IncomingMessage, remoteAddress?: string): ErrorReply | null {
    const { config, auth, running, isDraining } = this.options;
    const denied = checkLocalAccess(req.headers, config.allowedHosts);
    if (denied) return { code: 'forbidden_origin', message: denied };
    if (auth.check(req.headers, remoteAddress)) return { code: 'unauthorized', message: UNAUTHORIZED_MESSAGE };
    const refused = versionedRefusal(req.headers, running, isDraining);
    if (refused) return refused;
    if (!this.options.target()) {
      return { code: 'unsupported_capability', message: 'This sidecar does not commission over Bluetooth.' };
    }
    if (this.sockets.size >= MAX_CONNECTIONS) {
      return { code: 'busy', message: 'Too many Bluetooth carrier channels are open.' };
    }
    return null;
  }

  private accept(socket: WebSocket, correlationId: string): void {
    this.sockets.add(socket);
    const send = (message: BleServerMessage) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    const carrier = new SocketGattCarrier(send);
    let attached = false;
    let alive = true;
    socket.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, this.options.heartbeatMs ?? HEARTBEAT_MS);
    heartbeat.unref();
    const attachTimer = setTimeout(
      () => socket.close(CLOSE_CODES.policyViolation, 'no attach message'),
      Math.min(ATTACH_WAIT_MS, BLE_ATTACH_TIMEOUT_MS),
    );
    attachTimer.unref();
    const fail = (code: ErrorCode, message: string) => {
      send({ type: 'error', ...buildError(code, message, correlationId) });
      socket.close(CLOSE_CODES.policyViolation, code);
    };
    const release = () => {
      send({ type: 'release' });
      socket.close(CLOSE_CODES.normal, 'released');
    };
    socket.on('error', () => undefined);
    socket.on('message', (data) => {
      const message = parse(data);
      if (!message) return fail('validation_failed', 'Message does not match the wire contract.');
      if (message.type !== 'attach') {
        if (!attached) return fail('validation_failed', 'Attach a session first.');
        return carrier.handle(message);
      }
      if (attached) return fail('validation_failed', 'A session is already attached on this connection.');
      clearTimeout(attachTimer);
      try {
        this.options.target()?.attachCarrier(message.sessionId, carrier, release);
        attached = true;
        send({ type: 'attached', sessionId: message.sessionId });
      } catch (error) {
        if (error instanceof ApiError) return fail(error.code, error.message);
        fail('internal_error', 'The carrier could not be attached.');
      }
    });
    socket.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(attachTimer);
      this.sockets.delete(socket);
      // A channel that closes without saying why lost its carrier.
      carrier.lose('carrier_error');
    });
  }

  closeAll(code: number, reason: string): void {
    for (const socket of this.sockets) socket.close(code, reason);
  }

  terminate(): void {
    for (const socket of this.sockets) socket.terminate();
  }
}

function parse(data: unknown): BleClientMessage | null {
  try {
    const parsed = bleClientMessageSchema.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
