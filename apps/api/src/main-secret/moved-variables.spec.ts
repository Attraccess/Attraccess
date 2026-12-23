import { SERVER_SETTINGS_DEFAULTS } from '../settings/server-settings';
import { movedValues, originsToKeep, readMovedSettings, refuseRemovedVariables } from './moved-variables';

describe('variables that moved to Settings', () => {
  it.each([
    [{ ATTRACCESS_URL: 'https://a.example', VITE_ATTRACCESS_URL: 'https://b.example' }, 'https://a.example'],
    [{ ATTRACCESS_URL: ' ', VITE_ATTRACCESS_URL: 'https://b.example' }, 'https://b.example'],
    [{ SERVICE_URL_ATTRACCESS: 'https://c.example,https://d.example' }, 'https://c.example'],
    [{ SERVICE_URL_ATTRACCESS: 'not an address' }, undefined],
    [{}, undefined],
  ])('takes the address from %j', (env, url) => {
    expect(movedValues(env).ATTRACCESS_URL).toBe(url);
  });

  it('leaves out what earlier versions ignored, and says so without the value', () => {
    const ignored: string[] = [];
    const { server } = readMovedSettings(
      {
        TRUST_PROXY: 'my-proxy.example',
        MCP_OAUTH_CLIENTS: '{"client_secret":"hidden"}',
        ATTRACCESS_TRUSTED_ORIGINS: 'https://one.example,nonsense',
      },
      (message) => ignored.push(message),
    );
    expect(server.trustProxy ?? SERVER_SETTINGS_DEFAULTS.trustProxy).toBe('');
    expect(server.mcpOauthClients).toBeUndefined();
    expect(server.trustedOrigins).toEqual(['https://one.example']);
    expect(ignored).toHaveLength(3);
    expect(ignored.join()).not.toMatch(/my-proxy|hidden|nonsense/);
  });

  it.each(['ATTRACCESS_URL', 'SESSION_COOKIE_MAX_AGE', 'MAX_FILE_SIZE_BYTES', 'CACHE_MAX_AGE_DAYS'] as const)(
    'stops for an invalid %s, as earlier versions did',
    (name) => {
      expect(() => readMovedSettings({ [name]: 'wrong value' }, () => undefined)).toThrow(name);
      expect(() => readMovedSettings({ [name]: 'wrong value' }, () => undefined)).not.toThrow('wrong value');
    },
  );

  it('keeps an address approved that is not the one in Settings', () => {
    const moved = { url: 'https://old.example/x', publicInternetUrl: 'https://public.example', server: {} };
    const stored = { url: 'https://new.example', publicInternetUrl: 'https://public.example/' };
    expect(originsToKeep(moved, stored)).toEqual(['https://old.example']);
  });

  it('tells operators where to delete the variables', () => {
    expect(() => refuseRemovedVariables({ TRUST_PROXY: '' })).not.toThrow();
    expect(() => refuseRemovedVariables({ TRUST_PROXY: '1' })).toThrow(
      /A value you set only now was not copied[^]*compose/,
    );
    const device = { SERVICE_SECRETS_DIR: '/service-secrets', ATTRACCESS_LEFTOVER_VARIABLES: 'POSTGRES_PASSWORD,x y' };
    expect(() => refuseRemovedVariables(device)).toThrow(
      /are set: POSTGRES_PASSWORD\.[^]*attraccess-passwords[^]*fleet variable[^]*balena-update/,
    );
  });
});
