import {
  CLOSE_CODES,
  FEATURE_FAMILIES,
  OPERATIONS,
  type CapabilityReport,
  type CommandOutcomePayload,
  type DeviceStatePayload,
  type FeatureFamily,
  STORAGE_PATH,
  BLE_CHANNEL_PATH,
} from '@attraccess/matter-contract';
import { createServer, type RequestListener, type Server } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { TokenAuthenticator } from './auth';
import type { SidecarConfig } from './config';
import { EventStream } from './event-stream';
import { correlationIdFrom, requestPath, sendError } from './http-utils';
import type { StorageChannel } from './storage/channel';
import { BleCarrierChannel } from './ble/carrier-channel';
import { createLogger, type Logger } from './logger';
import { commissioningHandlers } from './commissioning/handlers';
import { fabricHandlers } from './fabric/handlers';
import { loadMatterPlatform, type MatterPlatform, type PlatformContext } from './matter-platform';
import { handleRequest, type FeatureHandlers, type PipelineDeps } from './request-pipeline';
import { SIDECAR_VERSION, versionInfo } from './version';
import { WebSocketHub } from './websocket-hub';

export type SidecarOptions = {
  config: SidecarConfig;
  logger?: Logger;
  /** Simulated or real feature handlers, keyed by operation ID. Families without a handler are unavailable. */
  features?: FeatureHandlers;
  loadPlatform?: (context: PlatformContext) => Promise<MatterPlatform>;
  now?: () => number;
  commit?: string;
};

export type Sidecar = {
  start(): Promise<{ port: number }>;
  stop(): Promise<void>;
  readonly stream: EventStream;
  readonly state: { ready: boolean; draining: boolean };
};

const PRUNE_INTERVAL_MS = 10_000;

export function capabilityReport(features: FeatureHandlers): CapabilityReport {
  const available = new Set<FeatureFamily>(['health']);
  for (const operation of OPERATIONS) if (features[operation.id]) available.add(operation.family);
  return {
    capabilities: FEATURE_FAMILIES.map((family) =>
      available.has(family)
        ? { family, defined: true as const, available: true }
        : { family, defined: true as const, available: false, reason: 'Not implemented in this sidecar release.' },
    ),
  };
}

export function createSidecar(options: SidecarOptions): Sidecar {
  const { config } = options;
  const logger = options.logger ?? createLogger();
  const features = options.features ?? {};
  const state = { configuration: true, matterPlatform: false, transport: false, ready: false, draining: false };
  const stream = new EventStream({
    maxEvents: config.replayMaxEvents,
    maxAgeMs: config.replayMaxAgeMs,
    now: options.now,
  });
  let platform: MatterPlatform | null = null;
  let server: Server | null = null;
  let hub: WebSocketHub | null = null;
  let storage: StorageChannel | null = null;
  let bleChannel: BleCarrierChannel | null = null;
  let pruneTimer: NodeJS.Timeout | undefined;
  let stopping: Promise<void> | null = null;
  /** The startup in progress, if any. A stop() that overlaps it waits for it, so the platform is closed before stop resolves. */
  let starting: Promise<unknown> | null = null;
  const running = { sidecar: SIDECAR_VERSION, matterJs: '' };
  const auth = new TokenAuthenticator(config.authTokens, logger);

  const readiness = () => {
    // Without attached storage there is no Matter: not ready. Stand-ins without a fabric need none.
    const attached = platform?.fabric ? platform.fabric.attached : platform !== null;
    const ready = state.ready && !state.draining && attached;
    return {
      status: ready ? 200 : 503,
      body: {
        status: state.draining ? 'draining' : ready ? 'ready' : 'starting',
        checks: {
          configuration: state.configuration,
          matterPlatform: state.matterPlatform,
          transport: state.transport,
          storage: attached,
          shuttingDown: state.draining,
        },
      },
    };
  };

  const deps: PipelineDeps = {
    config,
    running,
    logger,
    auth,
    isDraining: () => state.draining,
    features,
    builtIns: {
      'health.live': () => ({ status: 200, body: { status: 'live' } }),
      'health.ready': readiness,
      'health.version': () => ({ status: 200, body: versionInfo(running.matterJs, options.commit) }),
      'health.capabilities': () => ({ status: 200, body: capabilityReport(features) }),
    },
  };

  const listen = (instance: Server) =>
    new Promise<number>((resolve, reject) => {
      instance.once('error', reject);
      instance.listen(config.port, config.host, () => resolve((instance.address() as AddressInfo).port));
    });

  async function start() {
    try {
      const attempt = startUnsafe();
      starting = attempt;
      return await attempt;
    } catch (error) {
      // The shared stop path closes the platform once; a later stop() joins it instead of closing again.
      await stop().catch(() => undefined);
      throw error;
    }
  }

  /** Every wait during startup can overlap a stop(); bail out so a late start never revives a stopped sidecar. */
  function assertNotStopping() {
    if (state.draining) throw new Error('The sidecar was stopped while starting.');
  }

  async function startUnsafe() {
    const loaded = await (options.loadPlatform ?? loadMatterPlatform)({
      config,
      logger,
      onFabricChanged: (payload) => stream.publish('fabric.changed', payload),
      onCommissioningProgress: (payload) => stream.publish('commissioning.progress', payload),
      onDeviceState: (payload) => stream.publish('device.state', payload),
      onDeviceEvent: (payload) => stream.publish('device.event', payload),
      onSubscriptionReport: (payload) => stream.publish('subscription.report', payload),
    });
    if (state.draining) {
      // stop() ran while this platform was loading and never saw it; it waits for this start, so close it here.
      await loaded.close();
      assertNotStopping();
    }
    platform = loaded;
    // Explicit handlers win, so tests can still simulate features. Families without a handler stay unavailable.
    if (loaded.fabric) {
      for (const [id, handler] of Object.entries(fabricHandlers(loaded.fabric, loaded.subscriptions))) {
        (features as Record<string, unknown>)[id] ??= handler;
      }
    }
    if (loaded.fabric && loaded.subscriptions) {
      // Required here for the same reason as the fabric handlers: it is only needed once matter.js is loaded.
      const { subscriptionHandlers } = require('./subscriptions/handlers') as typeof import('./subscriptions/handlers');
      const publishState = (payload: DeviceStatePayload) => void stream.publish('device.state', payload);
      for (const [id, handler] of Object.entries(
        subscriptionHandlers(loaded.fabric, loaded.subscriptions, publishState),
      )) {
        (features as Record<string, unknown>)[id] ??= handler;
      }
    }
    if (loaded.fabric) {
      // Required here like the subscription handlers: it loads matter.js.
      const { commandHandlers } = require('./commands/handlers') as typeof import('./commands/handlers');
      const publishOutcome = (payload: CommandOutcomePayload, correlationId: string) =>
        void stream.publish('command.outcome', payload, {
          correlationId,
          causationId: null,
          initiator: { userId: null, requestId: payload.requestId },
        });
      for (const [id, handler] of Object.entries(commandHandlers(loaded.fabric, publishOutcome, logger))) {
        (features as Record<string, unknown>)[id] ??= handler;
      }
    }
    if (loaded.commissioning) {
      for (const [id, handler] of Object.entries(commissioningHandlers(loaded.commissioning))) {
        (features as Record<string, unknown>)[id] ??= handler;
      }
    }
    running.matterJs = loaded.version;
    state.matterPlatform = true;
    hub = new WebSocketHub(config, stream, running, () => state.draining, logger, auth);
    // Required here: the channel reaches matter.js through the fabric manager's errors.
    const { StorageChannel: Channel } = require('./storage/channel') as typeof import('./storage/channel');
    storage = new Channel({
      config,
      running,
      logger,
      auth,
      isDraining: () => state.draining,
      platform: () => platform,
    });
    bleChannel = new BleCarrierChannel({
      config,
      running,
      logger,
      auth,
      isDraining: () => state.draining,
      target: () => platform?.bluetooth ?? null,
    });
    const onRequest: RequestListener = (req, res) => {
      req.on('error', () => undefined);
      res.on('error', () => undefined);
      handleRequest(req, res, deps).catch(() => {
        const correlationId = correlationIdFrom(req.headers);
        logger('error', 'request failed', { correlationId });
        sendError(res, { code: 'internal_error', message: 'The request failed.' }, correlationId);
      });
    };
    server = config.tls
      ? createSecureServer({ cert: config.tls.cert, key: config.tls.key }, onRequest)
      : createServer(onRequest);
    // Bounds the whole request including a slow body, so the configured deadline also covers reading it.
    server.requestTimeout = config.requestDeadlineMs;
    server.headersTimeout = Math.min(config.requestDeadlineMs, 30_000);
    server.on('upgrade', (req, socket, head) => {
      if (requestPath(req.url) === STORAGE_PATH) {
        return storage?.handleUpgrade(req, socket, head, (socket as Socket).remoteAddress);
      }
      if (requestPath(req.url) === BLE_CHANNEL_PATH) {
        return bleChannel?.handleUpgrade(req, socket, head, (socket as Socket).remoteAddress);
      }
      hub?.handleUpgrade(req, socket, head);
    });
    server.on('clientError', (_error, socket) => socket.destroy());
    const instance = server;
    const port = await listen(instance);
    // A stop() that ran during listen() saw a server that was not listening yet, so this one must close it itself.
    if (state.draining) await new Promise<void>((resolve) => instance.close(() => resolve()));
    assertNotStopping();
    state.transport = true;
    state.ready = true;
    pruneTimer = setInterval(() => stream.prune(), PRUNE_INTERVAL_MS);
    pruneTimer.unref();
    stream.publish('sidecar.lifecycle', { phase: 'started' });
    stream.publish('sidecar.capabilities', capabilityReport(features));
    if (config.allowAttestationOverride) {
      logger(
        'warn',
        'the attestation override is enabled (MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE=true); never use this in production',
      );
    }
    logger('info', 'listening', {
      host: config.host,
      port,
      tls: config.tls !== null,
      ...(config.tls ? { tlsSource: config.tls.source } : {}),
    });
    if (config.insecureRemote) {
      logger('warn', 'serving plain HTTP on a non-loopback address (MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true)', {
        host: config.host,
      });
    }
    return { port };
  }

  async function shutdown() {
    state.draining = true;
    clearInterval(pruneTimer);
    const active = server;
    if (!active?.listening) {
      // A startup that overlaps this stop() bails out at its next check and closes what it opened since then.
      await starting?.catch(() => undefined);
      await closePlatform();
      state.ready = false;
      return;
    }
    stream.publish('sidecar.lifecycle', { phase: 'draining' });
    // Matter stops while the plugin still takes its last writes, within the grace period.
    await Promise.race([
      storage?.shutdown().catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, config.shutdownGraceMs).unref()),
    ]);
    const closed = new Promise<void>((resolve) => active.close(() => resolve()));
    hub?.closeAll(CLOSE_CODES.goingAway, 'sidecar shutting down');
    bleChannel?.closeAll(CLOSE_CODES.goingAway, 'sidecar shutting down');
    active.closeIdleConnections();
    const grace = new Promise<'timeout'>((resolve) =>
      setTimeout(() => resolve('timeout'), config.shutdownGraceMs).unref(),
    );
    if ((await Promise.race([closed.then(() => 'closed' as const), grace])) === 'timeout') {
      hub?.terminateAll();
      storage?.terminate();
      bleChannel?.terminate();
      active.closeAllConnections();
      await closed;
    }
    await closePlatform();
    state.ready = false;
  }

  async function closePlatform() {
    const active = platform;
    platform = null;
    await active?.close();
  }

  const stop = () => (stopping ??= shutdown());

  return {
    start,
    stop,
    stream,
    state: {
      get ready() {
        return state.ready && !state.draining;
      },
      get draining() {
        return state.draining;
      },
    },
  };
}
