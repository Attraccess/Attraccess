import type { X509Certificate } from 'crypto';
import * as http from 'http';
import * as https from 'https';
import { isIP } from 'net';
import * as tls from 'tls';
import { certificateCoversHost } from '../../tls/certificate-host';
import { PAIRING_SUBPROTOCOL } from '../security/session-framing';
import type { SiteTestFinding } from './site-test.dto';

/** Where the tests connect to. `address` was resolved from `host` before, so every step talks to the same machine. */
export interface SiteTarget {
  host: string;
  address: string;
  port: number;
  useSSL: boolean;
}

/** Attraccess's own endpoints, as the reader firmware asks for them. */
const WEBSOCKET_PATH = '/api/attractap/websocket';
const INFO_PATH = '/api/info';
const MAX_INFO_BYTES = 16 * 1024;

interface Greeting {
  /** Undefined when the chain is trusted. */
  error?: string;
  chain: X509Certificate[];
}

function serverName(target: SiteTarget): { servername?: string } {
  return isIP(target.host) ? {} : { servername: target.host };
}

function greet(target: SiteTarget, ca: readonly string[], signal: AbortSignal): Promise<Greeting> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: target.address,
      port: target.port,
      ...serverName(target),
      ca: [...ca],
      // The certificate is what is being tested: read it even when it is not trusted. Nothing is sent.
      rejectUnauthorized: false,
      checkServerIdentity: () => undefined,
    });
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('secureConnect', () => {
      const chain: X509Certificate[] = [];
      for (let next = socket.getPeerX509Certificate(); next && chain.length < 10; next = next.issuerCertificate) {
        if (chain.some((known) => known.fingerprint256 === next?.fingerprint256)) break;
        chain.push(next);
      }
      // Typed as an Error, but Node sets the code as a string.
      const { authorizationError } = socket;
      const error = socket.authorized ? undefined : String(authorizationError);
      end();
      resolve({ error, chain });
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
    socket.once('close', () => reject(new Error('The connection closed during the TLS handshake')));
  });
}

function findingFor(reader: Greeting, trustedByBrowsers: boolean): SiteTestFinding | null {
  if (!reader.error) return null;
  if (reader.error === 'DEPTH_ZERO_SELF_SIGNED_CERT') return 'self_signed';
  if (trustedByBrowsers) return 'not_trusted_by_reader';
  const top = reader.chain.at(-1);
  // The last certificate the server sent names where its issuer's certificate is: that one is missing.
  const issuerPublished = Boolean(top?.infoAccess?.includes('CA Issuers')) && top?.issuer !== top?.subject;
  return issuerPublished ? 'incomplete_chain' : 'unknown_authority';
}

/** What is wrong with the server's certificate from a reader's point of view; null when nothing is. */
export async function checkCertificate(
  target: SiteTarget,
  readerCas: readonly string[],
  signal: AbortSignal,
): Promise<SiteTestFinding | null> {
  const reader = await greet(target, readerCas, signal);
  const [leaf] = reader.chain;
  const now = Date.now();
  // A chain that verifies may still come with an old certificate nobody needs.
  if (reader.error && reader.chain.some(({ validTo }) => Date.parse(validTo) < now)) return 'expired';
  if (reader.error && reader.chain.some(({ validFrom }) => Date.parse(validFrom) > now)) return 'not_yet_valid';
  if (leaf && !certificateCoversHost(leaf, target.host)) return 'wrong_name';
  if (!reader.error) return null;
  const browser = await greet(target, tls.rootCertificates, signal);
  return findingFor(reader, !browser.error);
}

function request(target: SiteTarget, path: string, headers: http.OutgoingHttpHeaders, signal: AbortSignal) {
  const defaultPort = target.useSSL ? 443 : 80;
  const name = isIP(target.host) === 6 ? `[${target.host}]` : target.host;
  return (target.useSSL ? https : http).request({
    host: target.address,
    port: target.port,
    path,
    method: 'GET',
    headers: { host: target.port === defaultPort ? name : `${name}:${target.port}`, ...headers },
    agent: false,
    signal,
    ...serverName(target),
    // Reported by checkCertificate; a fault in it must not hide a fault in the proxy. No secret is sent.
    rejectUnauthorized: false,
  });
}

export interface UpgradeAnswer {
  status: number;
  protocol?: string;
  redirectsToHttps: boolean;
}

/** Asks for the readers' WebSocket and closes it again. No pairing starts: that takes a message from the reader. */
export function askForWebSocket(target: SiteTarget, signal: AbortSignal): Promise<UpgradeAnswer> {
  return new Promise((resolve, reject) => {
    const upgrade = request(
      target,
      WEBSOCKET_PATH,
      {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': Buffer.from('attraccess-check').toString('base64'),
        'sec-websocket-protocol': PAIRING_SUBPROTOCOL,
      },
      signal,
    );
    const answer = (response: http.IncomingMessage) => {
      const status = response.statusCode ?? 0;
      resolve({
        status,
        protocol: response.headers['sec-websocket-protocol'],
        redirectsToHttps: status >= 300 && status < 400 && /^https:/i.test(response.headers.location ?? ''),
      });
    };
    upgrade.once('upgrade', (response, socket) => {
      socket.on('error', () => undefined);
      socket.destroy();
      answer(response);
    });
    upgrade.once('response', (response) => {
      answer(response);
      response.destroy();
    });
    upgrade.once('error', reject);
    upgrade.end();
  });
}

/** Whether Attraccess answers at this address, as the reader finds out after a refused WebSocket. */
export function attraccessAnswers(target: SiteTarget, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const info = request(target, INFO_PATH, { accept: 'application/json' }, signal);
    info.once('response', (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
        if (body.length > MAX_INFO_BYTES) response.destroy();
      });
      response.once('close', () => resolve(response.statusCode === 200 && body.includes('"Attraccess API"')));
      response.once('error', () => resolve(false));
    });
    info.once('error', reject);
    info.end();
  });
}
