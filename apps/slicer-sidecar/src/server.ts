// The sidecar's HTTP(S) interface. Everything but the liveness check needs the service token.
import { bearerTokenMatches, isLoopbackHost, normaliseAllowedHost } from '@attraccess/sidecar-transport';
import {
  FRAME_PREFIX_BYTES,
  frameHeaderBytes,
  OPTION_KEYS_PARAM,
  parseFrameHeader,
  SLICER_CONTRACT_VERSION,
  SLICER_PATHS,
  slicerTlsIdentity,
  WARNINGS_HEADER,
  type ProfileKind,
  type ProfileSelection,
  type ProfileValues,
  type SliceHeader,
} from '@attraccess/slicer-contract';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ApiError } from './api-error';
import type { SidecarConfig } from './config';
import { Profiles } from './profiles';
import { checkHeader, slice } from './slice';
import { SIDECAR_VERSION } from './version';

const JOB_PREFIX = 'slicer-job-';
/** The largest request body; the limits of a request are checked against what it unpacks to. */
const MAX_BODY_BYTES = 512 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;

export interface Sidecar {
  server: Server;
  start(): Promise<number>;
  stop(): Promise<void>;
}

type Log = (message: string) => void;

function json(response: ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  response.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': data.length });
  response.end(data);
}

/** The body up to `maxBytes`. The connection stays open when it is longer, so the refusal reaches the client. */
async function* bodyOf(request: IncomingMessage, maxBytes: number): AsyncGenerator<Buffer> {
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new ApiError('too_large', 'The request is too large.');
    yield chunk as Buffer;
  }
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of bodyOf(request, MAX_JSON_BYTES)) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new ApiError('bad_request', 'The request is not JSON.');
  }
}

/** Splits the framed body into the header (in memory) and the plate (a file). */
async function receiveSlice(
  request: IncomingMessage,
  dir: string,
  maxBytes: number,
): Promise<{ header: SliceHeader; plate: string }> {
  const body = join(dir, 'request');
  const received = createWriteStream(body);
  await pipeline(bodyOf(request, maxBytes), received);
  const invalid = () => new ApiError('bad_request', 'The slice request is not framed correctly.');
  const handle = await open(body, 'r');
  try {
    const prefix = Buffer.alloc(FRAME_PREFIX_BYTES);
    const { bytesRead } = await handle.read(prefix, 0, FRAME_PREFIX_BYTES, 0);
    const headerBytes = frameHeaderBytes(prefix.subarray(0, bytesRead), received.bytesWritten);
    if (headerBytes === null) throw invalid();
    const json = Buffer.alloc(headerBytes);
    await handle.read(json, 0, headerBytes, FRAME_PREFIX_BYTES);
    const header = parseFrameHeader(json);
    if (!header) throw invalid();
    const plate = join(dir, 'plate.3mf');
    await pipeline(createReadStream(body, { start: FRAME_PREFIX_BYTES + headerBytes }), createWriteStream(plate));
    await rm(body);
    return { header: checkHeader(header), plate };
  } finally {
    await handle.close();
  }
}

export function createSidecar(
  config: SidecarConfig,
  log: Log = () => undefined,
  maxBodyBytes = MAX_BODY_BYTES,
): Sidecar {
  const profiles = new Profiles(config.profilesDir);
  const running = new Set<AbortController>();

  async function sliceRoute(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (running.size >= config.maxConcurrent) throw new ApiError('busy', 'The slicer is busy.');
    const controller = new AbortController();
    running.add(controller);
    // The plugin cancels by closing the request; a restart of either side does the same.
    response.on('close', () => controller.abort());
    let dir: string | null = null;
    try {
      dir = await mkdtemp(join(config.tempDir, JOB_PREFIX));
      const { header, plate } = await receiveSlice(request, dir, maxBodyBytes);
      const result = await slice(header, plate, dir, { config, profiles, log, signal: controller.signal });
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': result.size,
        [WARNINGS_HEADER]: encodeURIComponent(JSON.stringify(result.warnings)),
      });
      await pipeline(createReadStream(result.path), response);
    } catch (error) {
      // An unexpected error is logged with its stack where the request is answered.
      if (error instanceof ApiError && !controller.signal.aborted) log(`A slice failed: ${error.logLine}`);
      throw error;
    } finally {
      running.delete(controller);
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://sidecar');
    const is = (method: string, path: string) => request.method === method && url.pathname === path;
    if (is('GET', SLICER_PATHS.live)) return json(response, 200, { status: 'ok' });
    if (!bearerTokenMatches(request.headers.authorization, [config.token]))
      throw new ApiError('unauthorized', 'The token is missing or wrong.');
    if (is('GET', SLICER_PATHS.version))
      return json(response, 200, {
        sidecar: SIDECAR_VERSION,
        contract: SLICER_CONTRACT_VERSION,
        orcaslicer: config.orcaVersion,
      });
    if (is('GET', SLICER_PATHS.profiles)) return json(response, 200, await profiles.machines());
    if (is('GET', SLICER_PATHS.options))
      return json(
        response,
        200,
        await profiles.options(
          url.searchParams.get('vendor') ?? '',
          url.searchParams.get('machine') ?? '',
          (url.searchParams.get(OPTION_KEYS_PARAM) ?? '').split(',').filter((key) => /^\w{1,64}$/.test(key)),
        ),
      );
    if (is('POST', SLICER_PATHS.resolve)) {
      const body = await readJson<Partial<Record<ProfileKind, ProfileSelection>>>(request);
      const resolved: Partial<Record<ProfileKind, ProfileValues>> = {};
      for (const kind of ['machine', 'process', 'filament'] as const) {
        const selection = body?.[kind];
        if (selection) resolved[kind] = await profiles.resolve(kind, selection);
      }
      return json(response, 200, resolved);
    }
    if (is('POST', SLICER_PATHS.slice)) return sliceRoute(request, response);
    json(response, 404, { code: 'bad_request', message: 'Unknown path.' });
  }

  /** Only loopback names and the configured ones, so a web page cannot reach a local sidecar by DNS rebinding. */
  const hostAllowed = (header: string | undefined): boolean => {
    const name = normaliseAllowedHost((header ?? '').replace(/:\d+$/, ''));
    return name !== null && (isLoopbackHost(name) || config.allowedHosts.includes(name));
  };

  const listener = (request: IncomingMessage, response: ServerResponse) => {
    if (!hostAllowed(request.headers.host))
      return json(response, 403, { code: 'bad_request', message: 'This host name is not allowed.' });
    route(request, response).catch((error: unknown) => {
      if (response.headersSent || response.destroyed) return response.destroy();
      if (!(error instanceof ApiError)) log(`A request failed: ${error instanceof Error ? error.stack : error}`);
      const known = error instanceof ApiError ? error : new ApiError('slicer_failed', 'The sidecar failed.');
      // The rest of an unread body is thrown away, so the answer reaches the client.
      request.resume();
      json(response, known.status, { code: known.code, message: known.message, returnCode: known.returnCode });
    });
  };

  const identity = config.tls ? slicerTlsIdentity(config.token, config.allowedHosts) : null;
  const server: Server = identity
    ? createHttpsServer({ cert: identity.certificateChain, key: identity.privateKey }, listener)
    : createHttpServer(listener);

  return {
    server,
    async start() {
      // Folders a killed process left behind.
      for (const name of await readdir(config.tempDir))
        if (name.startsWith(JOB_PREFIX)) await rm(join(config.tempDir, name), { recursive: true, force: true });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, resolve);
      });
      const address = server.address();
      return typeof address === 'object' && address ? address.port : config.port;
    },
    async stop() {
      for (const controller of running) controller.abort();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
