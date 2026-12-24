import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { READER_UI_TIMING } from '@attraccess/plugins-backend-sdk';
import { logDestinationsSchema, logLevelsSchema } from '../logging/logging.config';
import { join } from 'path';
import { loadMainSecret } from '../main-secret/main-secret';
import { DEFAULT_STORAGE_ROOT } from './storage.config';
import { parseDatabaseTypeValue } from '../database/backend/database-type';

const PLACEHOLDER_VERSIONS = new Set(['', '0.0.0', 'undefined', 'null']);
export const DEFAULT_PLUGIN_DIR = join(DEFAULT_STORAGE_ROOT, 'plugins');

export const BUILD_TIME_VERSION: string | undefined = process.env.ATTRACCESS_VERSION;

export function resolveAppVersion(
  env: NodeJS.ProcessEnv = process.env,
  buildTimeVersion: string | undefined = BUILD_TIME_VERSION,
): string {
  const candidates = [buildTimeVersion, env.ATTRACCESS_VERSION, env.npm_package_version];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (trimmed.length === 0) continue;
    if (PLACEHOLDER_VERSIONS.has(trimmed)) continue;
    return trimmed;
  }
  return '0.0.0-dev';
}

export const PLUGIN_CHANNELS = ['latest', 'next'] as const;
export type PluginChannel = (typeof PLUGIN_CHANNELS)[number];

/**
 * The npm dist-tag a host installs plugins from by default: `next` on nightly images (see the Dockerfile), `latest`
 * everywhere else. Blank means unset; any other unknown value is rejected at boot by the app config schema.
 */
export function resolvePluginChannel(env: NodeJS.ProcessEnv = process.env): PluginChannel {
  return env.ATTRACCESS_PLUGIN_CHANNEL?.trim() === 'next' ? 'next' : 'latest';
}

export function resolvePluginDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.PLUGIN_DIR ?? join(env.STORAGE_ROOT ?? DEFAULT_STORAGE_ROOT, 'plugins');
}

/**
 * DATABASE_TYPE as the backend registry reads it (blanks and case ignored, unset or empty selects postgres), with the
 * same message for an unsupported value. The message never echoes a value that is not a plain name.
 */
const databaseTypeSchema = z
  .unknown()
  .optional()
  .transform((value, context) => {
    try {
      return parseDatabaseTypeValue(value);
    } catch (error) {
      context.addIssue({ code: 'custom', message: (error as Error).message });
      return z.NEVER;
    }
  });

export const DEFAULT_LICENSE_SERVER_URL = 'https://license.attraccess.com';

/** A blank value (`X=` in a `.env`, or `${X:-}` in compose) means unset: the default applies. */
function blankIsUnset<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema);
}

/** PEM text, or the same as one long line of base64: no path looks like that. */
const PASTED_CONTENT = /-----BEGIN|[\r\n]|^[\w+=][\w+/=]{99,}$/;

/** Refuses a pasted key or certificate here: as a path, later messages would print it to the log. */
const tlsFilePath = z
  .string()
  .refine((value) => !PASTED_CONTENT.test(value), 'must be the path of a file, not the content of the file');

export const AppEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3000),
    /** Database engine. Only `postgres` is supported; validated before any connection (see database/backend). */
    DATABASE_TYPE: databaseTypeSchema,
    /** Connection settings of the database. Required at startup (see database/postgres/postgres-config); errors never echo values. */
    DATABASE_URL: z.string().optional(),
    DATABASE_SSL: z.string().optional(),
    DATABASE_POOL_MAX: z.string().optional(),
    DATABASE_SCHEMA: z.string().optional(),
    LOG_LEVELS: logLevelsSchema,
    LOG_DESTINATIONS: logDestinationsSchema,
    LOG_FILE_PATH: z.string().optional(),
    VERSION: z.string().default(resolveAppVersion()),
    COMMIT_SHA: z.string().optional(),
    STATIC_FRONTEND_FILE_PATH: z.string().optional(),
    STATIC_DOCS_FILE_PATH: z.string().optional(),
    /** Plugin release channel: the npm dist-tag marketplace and installs use by default. Blank is the default `latest`. */
    ATTRACCESS_PLUGIN_CHANNEL: z.preprocess(
      // Trimmed like `resolvePluginChannel` reads it.
      (value) => (typeof value === 'string' ? value.trim() || undefined : value),
      z.enum(PLUGIN_CHANNELS).default('latest'),
    ),
    PLUGIN_DIR: z.string().min(1).default(resolvePluginDir),
    RESTART_BY_EXIT: blankIsUnset(z.stringbool().default(false)),
    DISABLE_PLUGINS: blankIsUnset(z.stringbool().default(false)),
    /** Turns off registration, license sync and telemetry: no request leaves this instance for the license server. */
    LICENSE_SERVER_ENABLED: blankIsUnset(z.stringbool().default(true)),
    /** Turns off the daily telemetry report only; the license sync keeps working. */
    TELEMETRY_ENABLED: blankIsUnset(z.stringbool().default(true)),
    /** The license server's origin, http or https; a trailing slash is dropped. */
    LICENSE_SERVER_URL: blankIsUnset(
      z
        .url({ protocol: /^https?$/ })
        .default(DEFAULT_LICENSE_SERVER_URL)
        .transform((url) => url.replace(/\/+$/, '')),
    ),
    /** Serves https with a certificate the server creates itself. Not together with the owner's files below. */
    SSL_GENERATE_SELF_SIGNED_CERTIFICATES: blankIsUnset(z.stringbool().default(false)),
    /** The owner's private key and certificate (PEM), always both; checked at startup (see tls/configured-tls). */
    SSL_KEY_FILE: blankIsUnset(tlsFilePath.optional()),
    SSL_CERT_FILE: blankIsUnset(tlsFilePath.optional()),
    /** Plugin pre-start / session-end hook timeout; the host caps it at 3 s. */
    READER_UI_HOOK_TIMEOUT_MS: z.coerce.number().int().positive().default(READER_UI_TIMING.hookDefaultTimeoutMs),
    /** Consecutive hook failures that open a plugin's circuit breaker. */
    READER_UI_BREAKER_THRESHOLD: z.coerce.number().int().positive().default(READER_UI_TIMING.breakerThreshold),
  })
  .superRefine((config, context) => {
    const files = (['SSL_KEY_FILE', 'SSL_CERT_FILE'] as const).filter((name) => config[name]);
    if (config.SSL_GENERATE_SELF_SIGNED_CERTIFICATES && files.length > 0) {
      context.addIssue({
        code: 'custom',
        message: `SSL_GENERATE_SELF_SIGNED_CERTIFICATES cannot be used together with ${files.join(' and ')}. Remove SSL_GENERATE_SELF_SIGNED_CERTIFICATES to use your own certificate, or remove the file settings to use a self-signed one.`,
      });
    } else if (files.length === 1) {
      const missing = files[0] === 'SSL_KEY_FILE' ? 'SSL_CERT_FILE' : 'SSL_KEY_FILE';
      context.addIssue({
        code: 'custom',
        message: `${files[0]} is set but ${missing} is not. Set both to use your own certificate, or remove both.`,
      });
    }
  });

export type AppConfigType = z.infer<typeof AppEnvSchema> & {
  GLOBAL_PREFIX: string;
  /** Created and stored by the server (see main-secret/). Empty until the startup conversion has run. Never log it. */
  MAIN_SECRET: string;
  LICENSO_PUBLIC_KEY: string;
};

const appConfigFactory = (): AppConfigType => {
  try {
    const env = AppEnvSchema.parse({
      ...process.env,
      PLUGIN_DIR: resolvePluginDir(),
    });

    return {
      ...env,
      GLOBAL_PREFIX: 'api',
      MAIN_SECRET: loadMainSecret(),
      LICENSO_PUBLIC_KEY: 'oPN_IZFgPiWDNcfHfXwVoDZ7DAm8JcezucY3EVy1wTI',
    };
  } catch (e) {
    const issues = e?.issues ?? e?.errors;
    const zodErrors = Array.isArray(issues)
      ? issues
          .map((err) => {
            const path = Array.isArray(err?.path) ? err.path.join('.') : '';
            return path ? `${path}: ${err?.message}` : `${err?.message}`;
          })
          .join('; ')
      : (e?.message ?? String(e));

    // eslint-disable-next-line no-console
    console.error('Failed to parse App Environment Variables:', zodErrors);
    throw new Error(zodErrors, { cause: e });
  }
};

export default registerAs('app', appConfigFactory);
