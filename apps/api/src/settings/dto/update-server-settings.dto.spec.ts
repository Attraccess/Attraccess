import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateServerSettingsDto } from './update-server-settings.dto';

const problems = async (body: object) =>
  (await validate(plainToInstance(UpdateServerSettingsDto, body), { whitelist: true, forbidNonWhitelisted: true })).map(
    ({ property }) => property,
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
    { telemetryEnabled: null },
    { somethingElse: true },
  ])('refuses %j', async (body) => {
    expect(await problems(body)).toEqual([Object.keys(body)[0]]);
  });
});
