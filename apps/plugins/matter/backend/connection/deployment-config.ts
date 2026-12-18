import { SERVICE_TOKEN_PATTERN } from '@attraccess/matter-contract';
import { deriveSidecarCaCertificate } from '@attraccess/matter-contract/tls-identity';
import { readFileSync } from 'node:fs';
import type { SidecarClientConfig } from '../client/rest-client';
import { isInsecureTransport } from '../client/url';
import { isCertificateBundle, normalizeUrl } from './validation';

/**
 * How the plugin trusts the sidecar's certificate when the deployment provides the connection:
 * - `derived`: the CA certificate derived from the token (`tls-identity` in the contract), the default for https;
 * - `ca_file`: the PEM bundle in `MATTER_SIDECAR_CA_FILE`, which always wins;
 * - `none`: plain HTTP to a loopback address, as `pnpm serve --with-matter` uses.
 * Node's default trust store is always used as well (see `trustedAuthorities`); verification is never turned off.
 */
export type DeploymentTrust = 'derived' | 'ca_file' | 'none';

/**
 * The connection the deployment provides in the API's environment, read once when the plugin starts (an API restart
 * applies a change). `MATTER_SIDECAR_URL` plus `MATTER_SIDECAR_AUTH_TOKEN` or `MATTER_SIDECAR_AUTH_TOKEN_FILE`
 * provide it; `MATTER_SIDECAR_CA_FILE` is optional. Without the URL and a token nothing is provided and the settings
 * stored through the UI apply, as before. When provided, the stored settings are locked.
 */
export type DeploymentConnection =
  | { provided: false }
  | {
      provided: true;
      /** Normalised; null when the variable holds no valid URL (then `problem` says so). */
      url: string | null;
      trust: DeploymentTrust | null;
      /** The PEM bundle read from `MATTER_SIDECAR_CA_FILE`, shown to administrators; it is public. */
      caCertificate: string | null;
      /** The client settings, or null when a variable is wrong. */
      client: SidecarClientConfig | null;
      /** What is wrong, for the status and the log. Names variables only; never a value from them. */
      problem: string | null;
    };

/** Nest injection token of the `DeploymentConnection` the plugin read at start. */
export const DEPLOYMENT_CONNECTION = Symbol('MATTER_DEPLOYMENT_CONNECTION');

type Env = Record<string, string | undefined>;
type FileReader = (path: string) => string;

const valueOf = (env: Env, name: string): string | undefined => {
  const value = env[name]?.trim();
  return value ? value : undefined;
};

function readToken(env: Env, readFile: FileReader): { token?: string; problem?: string } {
  const inline = valueOf(env, 'MATTER_SIDECAR_AUTH_TOKEN');
  const file = valueOf(env, 'MATTER_SIDECAR_AUTH_TOKEN_FILE');
  if (inline !== undefined && file !== undefined) {
    return { problem: 'MATTER_SIDECAR_AUTH_TOKEN and MATTER_SIDECAR_AUTH_TOKEN_FILE are both set; set only one.' };
  }
  let token = inline;
  if (file !== undefined) {
    try {
      token = readFile(file).trim();
    } catch {
      return { problem: 'MATTER_SIDECAR_AUTH_TOKEN_FILE: the file cannot be read.' };
    }
  }
  if (token === undefined || !SERVICE_TOKEN_PATTERN.test(token)) {
    const source = file !== undefined ? 'MATTER_SIDECAR_AUTH_TOKEN_FILE' : 'MATTER_SIDECAR_AUTH_TOKEN';
    return { problem: `${source}: the token must be 32-512 printable ASCII characters, without spaces.` };
  }
  return { token };
}

function readCa(env: Env, readFile: FileReader): { ca?: string; problem?: string } {
  const file = valueOf(env, 'MATTER_SIDECAR_CA_FILE');
  if (file === undefined) return {};
  let ca: string;
  try {
    ca = readFile(file).trim();
  } catch {
    return { problem: 'MATTER_SIDECAR_CA_FILE: the file cannot be read.' };
  }
  if (!isCertificateBundle(ca)) {
    return {
      problem: 'MATTER_SIDECAR_CA_FILE: the file must hold one or more X.509 PEM certificates (at most 64 KiB).',
    };
  }
  return { ca };
}

function readUrl(env: Env): { url: string | null; problem?: string } {
  const url = normalizeUrl(valueOf(env, 'MATTER_SIDECAR_URL') ?? '');
  if (url === null) {
    return {
      url: null,
      problem: 'MATTER_SIDECAR_URL: must be an http or https URL without credentials, query or fragment.',
    };
  }
  if (isInsecureTransport(url)) {
    return { url, problem: 'MATTER_SIDECAR_URL: plain http is only allowed to a loopback address; use https.' };
  }
  return { url };
}

/** Reads the deployment-provided connection. Never throws; a wrong variable becomes `problem`. */
export function readDeploymentConnection(
  env: Env = process.env,
  readFile: FileReader = (path) => readFileSync(path, 'utf8'),
): DeploymentConnection {
  const hasToken =
    valueOf(env, 'MATTER_SIDECAR_AUTH_TOKEN') !== undefined ||
    valueOf(env, 'MATTER_SIDECAR_AUTH_TOKEN_FILE') !== undefined;
  if (valueOf(env, 'MATTER_SIDECAR_URL') === undefined || !hasToken) return { provided: false };
  const url = readUrl(env);
  const token = readToken(env, readFile);
  const ca = readCa(env, readFile);
  const problem = url.problem ?? token.problem ?? ca.problem ?? null;
  const secure = url.url?.startsWith('https:') ?? false;
  // No trust while a variable is wrong: the connection is not used, and naming a trust (plain HTTP to the same host
  // for a LAN address, the derived certificate for an unusable token) would mislead.
  if (problem !== null || url.url === null || token.token === undefined) {
    return { provided: true, url: url.url, trust: null, caCertificate: ca.ca ?? null, client: null, problem };
  }
  const trust: DeploymentTrust = ca.ca ? 'ca_file' : secure ? 'derived' : 'none';
  // An explicit CA file wins; otherwise https trusts the CA derived from the same token the sidecar derives it from.
  const trusted = ca.ca ?? (trust === 'derived' ? deriveSidecarCaCertificate(token.token) : null);
  return {
    provided: true,
    url: url.url,
    trust,
    caCertificate: ca.ca ?? null,
    client: { url: url.url, token: token.token, caCertificate: trusted },
    problem: null,
  };
}
