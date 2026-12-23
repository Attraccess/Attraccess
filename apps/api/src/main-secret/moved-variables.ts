import { z } from 'zod';
import { originOfUrl, parseTrustedOrigins } from '../common/security/trusted-origins';
import { parseStaticClients } from '../mcp/mcp-oauth-rules';
import { type ServerSettings } from '../settings/server-settings';
import { isValidTrustProxyValue } from '../trust-proxy';

/** Environment variables of earlier versions that are settings now. Values are copied once, at the conversion. */
export const MOVED_VARIABLES = [
  'ATTRACCESS_URL',
  'ATTRACCESS_PUBLIC_INTERNET_URL',
  'ATTRACCESS_FRONTEND_URL',
  'ATTRACCESS_TRUSTED_ORIGINS',
  'TRUST_PROXY',
  'SESSION_COOKIE_MAX_AGE',
  'MAX_FILE_SIZE_BYTES',
  'CACHE_MAX_AGE_DAYS',
  'MCP_OAUTH_CLIENTS',
  'LICENSE_SERVER_ENABLED',
  'TELEMETRY_ENABLED',
] as const;
export type MovedVariable = (typeof MOVED_VARIABLES)[number];
export type MovedValues = Partial<Record<MovedVariable, string>>;

export const REMOVED_VARIABLES = ['AUTH_SESSION_SECRET', ...MOVED_VARIABLES] as const;

type Env = Readonly<Record<string, string | undefined>>;

/** `X=` in a `.env` and `${X:-}` in compose mean unset. */
export const isSet = (value: string | undefined): value is string => value !== undefined && value.trim() !== '';

export function movedValues(env: Env): MovedValues {
  const values: MovedValues = {};
  for (const name of MOVED_VARIABLES) if (isSet(env[name])) values[name] = env[name];
  // Earlier versions fell back to the address the frontend was built with.
  if (!values.ATTRACCESS_URL && isSet(env.VITE_ATTRACCESS_URL)) values.ATTRACCESS_URL = env.VITE_ATTRACCESS_URL;
  // Coolify's name for the address of the service. Its template used to set ATTRACCESS_URL from it.
  const coolifyUrl = env.SERVICE_URL_ATTRACCESS?.split(',')[0].trim();
  if (!values.ATTRACCESS_URL && originOfUrl(coolifyUrl)) values.ATTRACCESS_URL = coolifyUrl;
  return values;
}

export interface MovedSettings {
  /** `ATTRACCESS_URL` and `ATTRACCESS_PUBLIC_INTERNET_URL`: Settings has fields for these already, and those win. */
  url: string | null;
  publicInternetUrl: string | null;
  server: Partial<ServerSettings>;
}

const url = z.string().url();
const amount = z.coerce.number();
const positive = z.coerce.number().positive();
const toggle = z.stringbool();

/**
 * Reads the values with the rules earlier versions applied to them: a value that stopped their start throws, a value
 * they only warned about is reported to `ignored` and left out. Messages name the variable, never the value.
 */
export function readMovedSettings(values: MovedValues, ignored: (message: string) => void): MovedSettings {
  const invalid: string[] = [];
  const read = <T>(name: MovedVariable, schema: z.ZodType<T>): T | undefined => {
    const raw = values[name];
    if (raw === undefined) return undefined;
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    invalid.push(name);
    return undefined;
  };
  const server: Partial<ServerSettings> = {
    frontendUrl: read('ATTRACCESS_FRONTEND_URL', url),
    sessionCookieMaxAgeMs: read('SESSION_COOKIE_MAX_AGE', amount),
    maxFileSizeBytes: read('MAX_FILE_SIZE_BYTES', positive),
    imageCacheMaxAgeDays: read('CACHE_MAX_AGE_DAYS', positive),
    licenseServerEnabled: read('LICENSE_SERVER_ENABLED', toggle),
    telemetryEnabled: read('TELEMETRY_ENABLED', toggle),
  };
  const settings: MovedSettings = {
    url: read('ATTRACCESS_URL', url) ?? null,
    publicInternetUrl: read('ATTRACCESS_PUBLIC_INTERNET_URL', url) ?? null,
    server,
  };
  if (invalid.length > 0) {
    throw new Error(
      `These environment variables have an invalid value: ${invalid.join(', ')}. Correct them and start again; nothing was changed.`,
    );
  }

  if (values.TRUST_PROXY !== undefined) {
    if (isValidTrustProxyValue(values.TRUST_PROXY)) server.trustProxy = values.TRUST_PROXY.trim();
    else ignored('TRUST_PROXY is invalid and was not copied: no proxy is trusted. Set it in Settings.');
  }
  if (values.ATTRACCESS_TRUSTED_ORIGINS !== undefined) {
    let skipped = 0;
    server.trustedOrigins = parseTrustedOrigins(values.ATTRACCESS_TRUSTED_ORIGINS.split(','), () => skipped++);
    if (skipped > 0) ignored(`${skipped} invalid ATTRACCESS_TRUSTED_ORIGINS entries were not copied.`);
  }
  if (values.MCP_OAUTH_CLIENTS !== undefined) {
    try {
      parseStaticClients(values.MCP_OAUTH_CLIENTS);
      server.mcpOauthClients = values.MCP_OAUTH_CLIENTS.trim();
    } catch (error) {
      ignored(`MCP_OAUTH_CLIENTS is invalid and was not copied: ${(error as Error).message}`);
    }
  }
  return settings;
}

/** The origins earlier versions approved because of an address variable that is not the address in Settings. */
export function originsToKeep(moved: MovedSettings, stored: { url: string | null; publicInternetUrl: string | null }) {
  const known = [stored.url, stored.publicInternetUrl].map(originOfUrl);
  return [moved.url, moved.publicInternetUrl]
    .map(originOfUrl)
    .filter((origin): origin is string => origin !== null && !known.includes(origin));
}

export const UPDATE_DOCS_URL = 'https://docs.attraccess.com/#/en/installation/updating?id=fewer-environment-variables';

/**
 * Stops the start while a removed variable is still set, with all of them in one message. `closed` names stored values
 * no known secret opens: the last chance to say so, because later starts do not look for them.
 */
export function refuseRemovedVariables(env: Env = process.env, closed?: string): void {
  // The setup service of the balena stack names variables of its other services that are no longer needed.
  const ofOtherServices = (env.ATTRACCESS_LEFTOVER_VARIABLES ?? '').split(',').filter((name) => /^[A-Z_]+$/.test(name));
  const own = REMOVED_VARIABLES.filter((name) => isSet(env[name]));
  if (own.length + ofOtherServices.length === 0) return;
  throw new RemovedVariablesError(own, ofOtherServices, isSet(env.SERVICE_SECRETS_DIR), closed);
}

const BALENA_UPDATE_DOCS_URL = 'https://docs.attraccess.com/#/en/installation/balena-update';

export class RemovedVariablesError extends Error {
  readonly variables: readonly string[];

  /** `onBalena`: the setup service of the balena stack runs beside this one. */
  constructor(own: readonly string[], ofOtherServices: readonly string[], onBalena: boolean, closed?: string) {
    const variables = [...own, ...ofOtherServices];
    super(
      [
        `Attraccess does not start while these environment variables are set: ${variables.join(', ')}.`,
        closed
          ? `Some stored values cannot be read, neither with the main secret nor with AUTH_SESSION_SECRET. ${closed} ` +
            'If an earlier version ran with another AUTH_SESSION_SECRET after the update, set that one and start once ' +
            'more before you delete it. Otherwise enter these credentials again once Attraccess runs. Everything else ' +
            'is stored under the new main secret.'
          : 'Your data is ready for this version: everything is stored under the new main secret, which this start has ' +
            'checked.',
        'The values an existing installation had in its variables were copied to Settings at the conversion. A value ' +
          'you set only now was not copied: enter it in Settings.',
        ...(ofOtherServices.length > 0
          ? [
              `The device replaced the passwords in ${ofOtherServices.join(', ')}. The command "attraccess-passwords" ` +
                'in the service config-ui shows the new ones.',
            ]
          : []),
        onBalena
          ? `${closed ? 'Then delete them for this device.' : 'It is safe to delete them for this device now.'} They may be device variables or fleet variables: delete a ` +
            'fleet variable only when every device of the fleet has made its first start with this version.'
          : `${closed ? 'Then delete them:' : 'It is safe to delete them now.'} Remove them from your compose file, ` +
            '.env file or hosting panel, then start again.',
        `More: ${onBalena ? BALENA_UPDATE_DOCS_URL : UPDATE_DOCS_URL}`,
      ].join('\n'),
    );
    this.name = 'RemovedVariablesError';
    this.variables = variables;
  }
}
