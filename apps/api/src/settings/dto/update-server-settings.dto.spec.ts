import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FirstTimeSetupSettingsDto } from './first-time-setup-settings.dto';
import { UpdateSystemSettingsDto } from './update-system-settings.dto';

/** As the global pipe reads a body (main.bootstrap.ts). */
const read = <T extends object>(dto: new () => T, body: object): T =>
  plainToInstance(dto, body, { enableImplicitConversion: true });

/** Checked inside the body of the endpoint, so a missing nested validation shows. */
const problems = async (server: object) =>
  (await validate(read(UpdateSystemSettingsDto, { server }), { whitelist: true, forbidNonWhitelisted: true })).flatMap(
    ({ children }) => (children ?? []).map(({ property }) => property),
  );

describe('UpdateServerSettingsDto', () => {
  it.each([
    { frontendUrl: 'https://app.example.com' },
    { frontendUrl: null },
    { trustedOrigins: [] },
    { trustedOrigins: ['https://intranet.example.com', 'http://10.0.0.5:8080'] },
    { trustProxy: '' },
    { trustProxy: '2' },
    { trustProxy: 'loopback, 10.0.0.0/8' },
    { sessionCookieMaxAgeMs: 604_800_000 },
    { maxFileSizeBytes: 50 * 1024 * 1024 },
    { imageCacheMaxAgeDays: 0 },
    { mcpOauthClients: '' },
    { mcpOauthClients: '[{"client_id":"a","redirect_uris":["https://app.example.com/callback"]}]' },
    { licenseServerEnabled: false, telemetryEnabled: false },
  ])('accepts %j', async (body) => {
    expect(await problems(body)).toEqual([]);
  });

  it.each([
    { frontendUrl: 'not a url' },
    { trustedOrigins: ['https://*.example.com'] },
    { trustedOrigins: 'https://app.example.com' },
    { trustProxy: 'everyone' },
    { trustProxy: null },
    { sessionCookieMaxAgeMs: 0 },
    { sessionCookieMaxAgeMs: 401 * 24 * 60 * 60 * 1000 },
    { maxFileSizeBytes: 1 },
    { maxFileSizeBytes: 1024 * 1024 * 1024 },
    { imageCacheMaxAgeDays: -1 },
    { mcpOauthClients: '{' },
    { mcpOauthClients: '[{"client_id":"a","redirect_uris":["javascript:alert(1)"]}]' },
    { licenseServerEnabled: 'no' },
    { licenseServerEnabled: 'false' },
    { telemetryEnabled: 'false' },
    { telemetryEnabled: null },
    { somethingElse: true },
  ])('refuses %j', async (body) => {
    expect(await problems(body)).toEqual([Object.keys(body)[0]]);
  });

  it('takes only the two choices of the wizard without a sign-in', async () => {
    const body = read(FirstTimeSetupSettingsDto, {
      app: { url: 'https://space.example' },
      server: {
        licenseServerEnabled: false,
        telemetryEnabled: false,
        trustedOrigins: ['https://evil.example'],
        trustProxy: 'true',
        frontendUrl: 'https://evil.example',
        mcpOauthClients: '[]',
      },
    });
    expect(await validate(body, { whitelist: true })).toEqual([]);
    expect(body.app?.url).toBe('https://space.example');
    expect({ ...body.server }).toEqual({ licenseServerEnabled: false, telemetryEnabled: false });
    expect(await validate(read(FirstTimeSetupSettingsDto, { server: { telemetryEnabled: 'false' } }))).toHaveLength(1);
  });
});
