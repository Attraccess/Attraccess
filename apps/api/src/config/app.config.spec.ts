import { inspect } from 'util';
import { UPGRADE_DOCS_URL } from '../database/backend/database-type';
import { resolveDatabaseBackend } from '../database/backend';
import { loadMainSecret } from '../main-secret/main-secret';
import appConfig, {
  AppEnvSchema,
  DEFAULT_PLUGIN_DIR,
  resolveAppVersion,
  resolvePluginChannel,
  resolvePluginDir,
} from './app.config';

describe('license server configuration', () => {
  const parse = (env: Record<string, string> = {}) => AppEnvSchema.parse({ ...env });

  it('is on by default, with the public license server', () => {
    expect(parse()).toMatchObject({
      LICENSE_SERVER_ENABLED: true,
      TELEMETRY_ENABLED: true,
      LICENSE_SERVER_URL: 'https://license.attraccess.com',
    });
  });

  it.each([
    ['false', false],
    ['0', false],
    ['true', true],
  ])('reads %s as %s (a string "false" is not truthy)', (value, expected) => {
    expect(parse({ LICENSE_SERVER_ENABLED: value, TELEMETRY_ENABLED: value })).toMatchObject({
      LICENSE_SERVER_ENABLED: expected,
      TELEMETRY_ENABLED: expected,
    });
  });

  it('rejects a server url that is not a url', () => {
    expect(() => parse({ LICENSE_SERVER_URL: 'not a url' })).toThrow();
  });

  it.each(['ftp://license.example', 'javascript:alert(1)', 'file:///etc/passwd'])(
    'rejects the non-http server url %s',
    (url) => {
      expect(() => parse({ LICENSE_SERVER_URL: url })).toThrow();
    },
  );

  it('accepts an http(s) server url and drops trailing slashes', () => {
    expect(parse({ LICENSE_SERVER_URL: 'http://localhost:3333//' }).LICENSE_SERVER_URL).toBe('http://localhost:3333');
    expect(parse({ LICENSE_SERVER_URL: 'https://ls.example/' }).LICENSE_SERVER_URL).toBe('https://ls.example');
  });

  it.each(['', '   '])('treats the blank value %j as unset, so the defaults apply', (blank) => {
    expect(parse({ LICENSE_SERVER_ENABLED: blank, TELEMETRY_ENABLED: blank, LICENSE_SERVER_URL: blank })).toMatchObject(
      {
        LICENSE_SERVER_ENABLED: true,
        TELEMETRY_ENABLED: true,
        LICENSE_SERVER_URL: 'https://license.attraccess.com',
      },
    );
  });

  it('has no setting for the verification key', () => {
    expect(Object.keys(AppEnvSchema.shape).filter((key) => /PUBLIC_KEY|LICENSO/.test(key))).toEqual([]);
  });
});

describe.each(['DISABLE_PLUGINS', 'RESTART_BY_EXIT'] as const)('%s', (name) => {
  const parse = (value?: string) => AppEnvSchema.parse({ AUTH_SESSION_SECRET: 'test-secret', [name]: value })[name];

  it.each([
    ['false', false],
    ['0', false],
    ['true', true],
    ['1', true],
  ])('reads %s as %s', (value, expected) => {
    expect(parse(value)).toBe(expected);
  });

  it.each([undefined, '', '   '])('is off when the value is %j', (value) => {
    expect(parse(value)).toBe(false);
  });

  it('stops the start on any other text and names the setting', () => {
    const originalEnv = process.env;
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    process.env = { ...originalEnv, AUTH_SESSION_SECRET: 'test-secret', [name]: 'maybe' };
    try {
      expect(() => appConfig()).toThrow();
      expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.stringContaining(`${name}: `));
    } finally {
      process.env = originalEnv;
      consoleError.mockRestore();
    }
  });
});

describe('SSL configuration', () => {
  const parse = (env: Record<string, string> = {}) => AppEnvSchema.parse({ ...env });
  const messages = (env: Record<string, string>) =>
    AppEnvSchema.safeParse({ ...env }).error?.issues.map((issue) => issue.message);

  it.each([
    ...['false', '0', 'no', 'off', '', '  '].map((value) => [value, false] as const),
    ...['true', '1', 'yes', 'on'].map((value) => [value, true] as const),
  ])('reads SSL_GENERATE_SELF_SIGNED_CERTIFICATES=%j as %s', (value, expected) => {
    expect(parse({ SSL_GENERATE_SELF_SIGNED_CERTIFICATES: value }).SSL_GENERATE_SELF_SIGNED_CERTIFICATES).toBe(
      expected,
    );
  });

  it('is off without any setting or with blank ones', () => {
    for (const env of [{}, { SSL_KEY_FILE: '', SSL_CERT_FILE: ' ' }]) {
      const config = parse(env);
      expect(config.SSL_GENERATE_SELF_SIGNED_CERTIFICATES).toBe(false);
      expect(config.SSL_KEY_FILE).toBeUndefined();
      expect(config.SSL_CERT_FILE).toBeUndefined();
    }
  });

  it('accepts both files, also with self-signed certificates switched off', () => {
    const files = { SSL_KEY_FILE: `/${'folder/'.repeat(20)}key`, SSL_CERT_FILE: 'cert.pem' };
    expect(parse({ ...files, SSL_GENERATE_SELF_SIGNED_CERTIFICATES: 'false' })).toMatchObject(files);
  });

  it.each([
    [{ SSL_KEY_FILE: 'key.pem' }, 'SSL_KEY_FILE is set but SSL_CERT_FILE is not.'],
    [{ SSL_CERT_FILE: 'cert.pem', SSL_KEY_FILE: '' }, 'SSL_CERT_FILE is set but SSL_KEY_FILE is not.'],
    [
      { SSL_KEY_FILE: 'key.pem', SSL_CERT_FILE: 'cert.pem', SSL_GENERATE_SELF_SIGNED_CERTIFICATES: 'true' },
      'SSL_GENERATE_SELF_SIGNED_CERTIFICATES cannot be used together with SSL_KEY_FILE and SSL_CERT_FILE.',
    ],
    [
      { SSL_CERT_FILE: 'cert.pem', SSL_GENERATE_SELF_SIGNED_CERTIFICATES: '1' },
      'SSL_GENERATE_SELF_SIGNED_CERTIFICATES cannot be used together with SSL_CERT_FILE.',
    ],
  ])('refuses %j and names the variables', (env, message) => {
    expect(messages(env)).toEqual([expect.stringContaining(message)]);
  });

  const pem = `-----BEGIN PRIVATE KEY-----\n${'pastedSecret'.repeat(10)}\n-----END PRIVATE KEY-----`;
  it.each([
    ['SSL_KEY_FILE', 'PEM', pem],
    ['SSL_CERT_FILE', 'PEM', pem],
    ['SSL_KEY_FILE', 'base64', Buffer.from(pem).toString('base64')],
    ['SSL_KEY_FILE', 'the body', 'pastedSecret'.repeat(10)],
  ])('refuses pasted content in %s (%s) without repeating it', (name, _form, content) => {
    const previous = process.env;
    process.env = { ...previous, SSL_KEY_FILE: 'key.pem', SSL_CERT_FILE: 'cert.pem', [name]: content };
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      let error: Error | undefined;
      try {
        appConfig();
      } catch (reason) {
        error = reason as Error;
      }
      expect(error?.message).toBe(`${name}: must be the path of a file, not the content of the file`);
      const reported = inspect([error, consoleError.mock.calls]);
      for (const line of content.split('\n')) expect(reported).not.toContain(line);
    } finally {
      process.env = previous;
      jest.restoreAllMocks();
    }
  });

  it('stops the start with the variable name for any other text', () => {
    const previous = process.env;
    process.env = { ...previous, SSL_GENERATE_SELF_SIGNED_CERTIFICATES: 'maybe' };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => appConfig()).toThrow(/^SSL_GENERATE_SELF_SIGNED_CERTIFICATES: /);
    } finally {
      process.env = previous;
      jest.restoreAllMocks();
    }
  });
});

describe('plugin channel configuration', () => {
  const parse = (value?: string) => AppEnvSchema.parse({ ATTRACCESS_PLUGIN_CHANNEL: value });

  it('defaults to latest, also when blank', () => {
    expect(parse().ATTRACCESS_PLUGIN_CHANNEL).toBe('latest');
    expect(parse('').ATTRACCESS_PLUGIN_CHANNEL).toBe('latest');
  });

  it.each(['latest', 'next'])('accepts %s', (channel) => {
    expect(parse(channel).ATTRACCESS_PLUGIN_CHANNEL).toBe(channel);
    expect(resolvePluginChannel({ ATTRACCESS_PLUGIN_CHANNEL: channel })).toBe(channel);
  });

  it('ignores surrounding blanks, as the runtime reading does', () => {
    expect(parse(' next ').ATTRACCESS_PLUGIN_CHANNEL).toBe('next');
    expect(parse('  ').ATTRACCESS_PLUGIN_CHANNEL).toBe('latest');
    expect(resolvePluginChannel({ ATTRACCESS_PLUGIN_CHANNEL: ' next ' })).toBe('next');
  });

  it('rejects any other value at boot', () => {
    expect(() => parse('beta')).toThrow();
  });

  it('resolves to latest unless next is set', () => {
    expect(resolvePluginChannel({})).toBe('latest');
    expect(resolvePluginChannel({ ATTRACCESS_PLUGIN_CHANNEL: '' })).toBe('latest');
  });
});

describe('plugin directory configuration', () => {
  it('defaults PLUGIN_DIR when it is not configured', () => {
    expect(AppEnvSchema.parse({}).PLUGIN_DIR).toBe(resolvePluginDir());
  });

  it('uses the configured storage root for the default plugin directory', () => {
    expect(resolvePluginDir({ STORAGE_ROOT: '/custom/storage' })).toBe('/custom/storage/plugins');
  });

  it('uses the default storage root when neither directory is configured', () => {
    expect(resolvePluginDir({})).toBe(DEFAULT_PLUGIN_DIR);
  });

  it('preserves an explicitly configured plugin directory', () => {
    expect(AppEnvSchema.parse({ PLUGIN_DIR: '/custom/plugins' }).PLUGIN_DIR).toBe('/custom/plugins');
  });
});

describe('resolveAppVersion', () => {
  it('prefers the webpack-injected build-time version over any env var', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: '2.0.0',
          npm_package_version: '0.0.16',
        },
        '1.5.2',
      ),
    ).toBe('1.5.2');
  });

  it('falls back to env.ATTRACCESS_VERSION when build-time version is undefined', () => {
    expect(resolveAppVersion({ ATTRACCESS_VERSION: '1.5.2' }, undefined)).toBe('1.5.2');
  });

  it('falls back to env.ATTRACCESS_VERSION when build-time version is the 0.0.0 placeholder', () => {
    expect(resolveAppVersion({ ATTRACCESS_VERSION: '1.5.2' }, '0.0.0')).toBe('1.5.2');
  });

  it('prefers ATTRACCESS_VERSION when set to a real semver', () => {
    expect(resolveAppVersion({ ATTRACCESS_VERSION: '1.5.2' }, undefined)).toBe('1.5.2');
  });

  it('prefers ATTRACCESS_VERSION over npm_package_version', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: '1.5.2',
          npm_package_version: '0.0.16',
        },
        undefined,
      ),
    ).toBe('1.5.2');
  });

  it('falls back to npm_package_version when ATTRACCESS_VERSION is missing', () => {
    expect(resolveAppVersion({ npm_package_version: '1.5.2' }, undefined)).toBe('1.5.2');
  });

  it('returns 0.0.0-dev when build-time + both env vars are missing', () => {
    expect(resolveAppVersion({}, undefined)).toBe('0.0.0-dev');
  });

  it('treats empty strings as missing', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: '',
          npm_package_version: '',
        },
        '',
      ),
    ).toBe('0.0.0-dev');
  });

  it('treats the literal string "undefined" as missing (webpack DefinePlugin edge case)', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: 'undefined',
        },
        'undefined',
      ),
    ).toBe('0.0.0-dev');
  });

  it('treats the literal string "null" as missing', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: 'null',
        },
        undefined,
      ),
    ).toBe('0.0.0-dev');
  });

  it('treats the placeholder "0.0.0" as missing (unreleased version in apps/api/package.json)', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: '0.0.0',
        },
        '0.0.0',
      ),
    ).toBe('0.0.0-dev');
  });

  it('trims whitespace around the value', () => {
    expect(resolveAppVersion({ ATTRACCESS_VERSION: '  1.5.2  ' }, undefined)).toBe('1.5.2');
  });

  it('skips ATTRACCESS_VERSION placeholder and uses npm_package_version fallback', () => {
    expect(
      resolveAppVersion(
        {
          ATTRACCESS_VERSION: '0.0.0',
          npm_package_version: '1.5.2',
        },
        undefined,
      ),
    ).toBe('1.5.2');
  });

  it('keeps prerelease/v-prefixed semver strings verbatim', () => {
    expect(resolveAppVersion({ ATTRACCESS_VERSION: 'v1.5.2-beta.1' }, undefined)).toBe('v1.5.2-beta.1');
  });

  it('defaults to process.env when no argument is given', () => {
    const originalAttra = process.env.ATTRACCESS_VERSION;
    const originalNpm = process.env.npm_package_version;
    try {
      process.env.ATTRACCESS_VERSION = '9.9.9';
      delete process.env.npm_package_version;
      expect(resolveAppVersion(undefined, undefined)).toBe('9.9.9');
    } finally {
      if (originalAttra === undefined) delete process.env.ATTRACCESS_VERSION;
      else process.env.ATTRACCESS_VERSION = originalAttra;
      if (originalNpm === undefined) delete process.env.npm_package_version;
      else process.env.npm_package_version = originalNpm;
    }
  });
});

describe('application configuration factory', () => {
  const originalEnv = process.env;
  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });
  it('resolves constants and the main secret from its file, never from the environment', () => {
    process.env = { STORAGE_ROOT: originalEnv.STORAGE_ROOT, MAIN_SECRET: 'from-the-environment' };
    expect(appConfig()).toMatchObject({
      GLOBAL_PREFIX: 'api',
      PLUGIN_DIR: resolvePluginDir({ STORAGE_ROOT: originalEnv.STORAGE_ROOT }),
      MAIN_SECRET: loadMainSecret(),
    });
    expect(loadMainSecret()).toHaveLength(43);
  });
  it('surfaces invalid environment values', () => {
    process.env = { PORT: 'invalid' };
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => appConfig()).toThrow();
    expect(error).toHaveBeenCalled();
  });
});

describe('DATABASE_TYPE', () => {
  const secret = 'postgres://user:hunter2@db.example/attraccess';
  const parse = (value: string | undefined) => AppEnvSchema.shape.DATABASE_TYPE.safeParse(value);

  it.each([undefined, '', '   ', 'postgres', 'PostgreS', ' postgres ', 'POSTGRES'])(
    'reads %p as postgres, like the backend',
    (value) => {
      expect(parse(value)).toMatchObject({ success: true, data: 'postgres' });
      expect(resolveDatabaseBackend({ DATABASE_TYPE: value }).type).toBe('postgres');
    },
  );

  it.each(['sqlite', 'mysql', secret])('rejects %p with the backend message', (value) => {
    const result = parse(value);
    expect(result.success).toBe(false);
    const expected = (() => {
      try {
        resolveDatabaseBackend({ DATABASE_TYPE: value });
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error('expected the backend to reject the value');
    })();
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([expected]);
  });

  describe('the app configuration factory', () => {
    const previous = { ...process.env };
    let consoleError: jest.SpyInstance;
    beforeEach(() => {
      consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      process.env = { ...previous };
      jest.restoreAllMocks();
    });

    it('fails with a readable message that names the field and never echoes the value', () => {
      process.env.DATABASE_TYPE = secret;
      let message = '';
      try {
        appConfig();
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toBe(
        `DATABASE_TYPE: Unsupported DATABASE_TYPE (redacted: not a database type name). Supported values: postgres. See ${UPGRADE_DOCS_URL}.`,
      );
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain('hunter2');
    });

    it('accepts a differently cased value', () => {
      process.env.DATABASE_TYPE = ' PostgreS ';
      expect(appConfig().DATABASE_TYPE).toBe('postgres');
    });
  });
});
