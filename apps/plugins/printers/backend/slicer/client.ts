// Requests to the slicer sidecar. Uses node:http(s): a slice may take longer than `fetch` waits for the answer.
import { Inject, Injectable } from '@nestjs/common';
import {
  encodeSliceRequest,
  isCompatibleContract,
  OPTION_KEYS_PARAM,
  SLICER_PATHS,
  SLICER_TLS,
  slicerCaCertificate,
  WARNINGS_HEADER,
  type MachineOptions,
  type MachineProfileInfo,
  type ProfileKind,
  type ProfileSelection,
  type ProfileValues,
  type SliceErrorBody,
  type SliceErrorCode,
  type SliceHeader,
  type SlicerVersion,
} from '@attraccess/slicer-contract';
import { createWriteStream } from 'node:fs';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline } from 'node:stream/promises';
import { rootCertificates, type TLSSocket } from 'node:tls';
import { MAX_RESULT_BYTES } from './limits';
import { READ_KEYS } from './offered';
import { SlicerSettings, type SlicerConnection } from './settings.service';

export type SlicerProblem =
  | 'not_configured'
  | 'settings_invalid'
  | 'unreachable'
  | 'certificate'
  | 'incompatible'
  | 'result_too_large'
  | SliceErrorCode;

export class SlicerError extends Error {
  constructor(
    readonly problem: SlicerProblem,
    readonly returnCode?: number,
    /** Unreachable, and no connection was ever made: nothing was started there. */
    readonly neverReached = false,
    /** What the sidecar says about it, in English and for the log. */
    readonly details?: string,
  ) {
    super(problem);
    this.name = 'SlicerError';
  }
}

/** How long questions other than slicing may take. */
const ANSWER_MS = 20_000;
/** How long the pages wait to learn whether the sidecar is there at all. */
export const PRESENCE_MS = 3_000;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_RESPONSE_HEADER_BYTES = 64 * 1024;

const CERTIFICATE = /CERT|SIGNATURE|ALTNAME|ISSUER/;
const NOT_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

/**
 * A sidecar with another token presents a certificate from a CA of the same name that this token does not derive: the
 * token is what is wrong. Any other certificate that does not verify is a certificate problem.
 */
function problemOf(error: NodeJS.ErrnoException, issuer: string | undefined): SlicerError {
  const code = error.code ?? '';
  if (!CERTIFICATE.test(code)) return new SlicerError('unreachable', undefined, NOT_CONNECTED.has(code));
  const otherToken = issuer === SLICER_TLS.caName && code !== 'ERR_TLS_CERT_ALTNAME_INVALID';
  return new SlicerError(otherToken ? 'unauthorized' : 'certificate');
}

export function sendToSidecar(
  { url, token }: SlicerConnection,
  path: string,
  body: Buffer | null,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  const target = new URL(`${url}${path}`);
  const secure = target.protocol === 'https:';
  return new Promise((resolve, reject) => {
    let issuer: string | undefined;
    const request = (secure ? httpsRequest : httpRequest)(
      target,
      {
        method: body ? 'POST' : 'GET',
        signal,
        agent: false,
        // The warnings come in a header, and names in other scripts take many bytes there.
        maxHeaderSize: MAX_RESPONSE_HEADER_BYTES,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Length': body.length, 'Content-Type': 'application/octet-stream' } : {}),
        },
        // The certificate the sidecar derives from the token, or one of a public authority (behind a proxy).
        ...(secure ? { ca: [...rootCertificates, certificateOf(token)] } : {}),
      },
      resolve,
    );
    // Who signed the certificate, noted before it is verified: a failed verification leaves nothing to look at.
    if (secure)
      request.once('socket', (socket) =>
        socket.prependOnceListener('secure', () => {
          issuer = String((socket as TLSSocket).getPeerCertificate().issuer?.CN ?? '');
        }),
      );
    request.on('error', (error: NodeJS.ErrnoException) => reject(problemOf(error, issuer)));
    request.end(body ?? undefined);
  });
}

async function readBody(response: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += (chunk as Buffer).length;
    if (size > MAX_JSON_BYTES) throw new SlicerError('incompatible');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function refusal(response: IncomingMessage): Promise<SlicerError> {
  try {
    const { code, returnCode, message } = JSON.parse((await readBody(response)).toString('utf8')) as SliceErrorBody;
    if (response.statusCode === 401) return new SlicerError('unauthorized');
    if (typeof code === 'string')
      return new SlicerError(code, returnCode, false, typeof message === 'string' ? message.slice(0, 500) : undefined);
  } catch {
    // Not the sidecar's answer.
  }
  return new SlicerError(response.statusCode === 401 ? 'unauthorized' : 'incompatible');
}

/** Deriving it takes a tenth of a second of the server's time; the token hardly ever changes. */
let derived: { token: string; certificate: string } | null = null;
function certificateOf(token: string): string {
  if (derived?.token !== token) derived = { token, certificate: slicerCaCertificate(token) };
  return derived.certificate;
}

@Injectable()
export class SlicerClient {
  constructor(@Inject(SlicerSettings) private readonly settings: SlicerSettings) {}

  private async connection(): Promise<SlicerConnection> {
    const connection = await this.settings.connection().catch(() => {
      throw new SlicerError('settings_invalid');
    });
    if (!connection) throw new SlicerError('not_configured');
    return connection;
  }

  private async ask<T>(path: string, body?: unknown, timeout = ANSWER_MS): Promise<T> {
    const signal = AbortSignal.timeout(timeout);
    const response = await sendToSidecar(
      await this.connection(),
      path,
      body === undefined ? null : Buffer.from(JSON.stringify(body)),
      signal,
    );
    if (response.statusCode !== 200) throw await refusal(response);
    try {
      return JSON.parse((await readBody(response)).toString('utf8')) as T;
    } catch (error) {
      throw error instanceof SlicerError ? error : new SlicerError('incompatible');
    }
  }

  async version(timeout?: number): Promise<SlicerVersion> {
    const version = await this.ask<SlicerVersion>(SLICER_PATHS.version, undefined, timeout);
    if (typeof version?.contract !== 'string' || !isCompatibleContract(version.contract))
      throw new SlicerError('incompatible');
    return version;
  }

  machines(): Promise<MachineProfileInfo[]> {
    return this.ask(SLICER_PATHS.profiles);
  }

  /** The profiles for a printer profile, with the values the plugin reads. */
  options(vendor: string, machine: string): Promise<MachineOptions> {
    const query = { vendor, machine, [OPTION_KEYS_PARAM]: READ_KEYS.join(',') };
    return this.ask(`${SLICER_PATHS.options}?${new URLSearchParams(query)}`);
  }

  resolve(
    selections: Partial<Record<ProfileKind, ProfileSelection>>,
  ): Promise<Partial<Record<ProfileKind, ProfileValues>>> {
    return this.ask(SLICER_PATHS.resolve, selections);
  }

  /** Writes the result to `target` and returns the slicer's warnings. Aborting `signal` stops the slice. */
  async slice(header: SliceHeader, plate: Buffer, target: string, signal: AbortSignal): Promise<string[]> {
    const connection = await this.connection();
    // The sidecar ends a slice at its own limit; this only ends a connection that died silently.
    const limit = AbortSignal.any([signal, AbortSignal.timeout((header.limits.timeoutSeconds + 120) * 1000)]);
    const response = await sendToSidecar(connection, SLICER_PATHS.slice, encodeSliceRequest(header, plate), limit);
    if (response.statusCode !== 200) throw await refusal(response);
    let size = 0;
    try {
      await pipeline(
        response,
        async function* bounded(source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            size += chunk.length;
            if (size > MAX_RESULT_BYTES) throw new SlicerError('result_too_large');
            yield chunk;
          }
        },
        createWriteStream(target),
        { signal: limit },
      );
    } catch (error) {
      throw error instanceof SlicerError ? error : new SlicerError('unreachable');
    }
    try {
      const warnings: unknown = JSON.parse(decodeURIComponent(String(response.headers[WARNINGS_HEADER] ?? '[]')));
      return Array.isArray(warnings) ? warnings.map(String).slice(0, 20) : [];
    } catch {
      return [];
    }
  }
}
