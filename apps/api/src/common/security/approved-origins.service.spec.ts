import { Logger } from '@nestjs/common';
import type { Express, Request } from 'express';
import request from 'supertest';
import { SettingsService } from '../../settings/settings.service';
import { SERVER_SETTINGS_DEFAULTS, type ServerSettings, useServerSettings } from '../../settings/server-settings';
import { ApprovedOriginsService } from './approved-origins.service';
import { originOfUrl, parseTrustedOrigins } from './trusted-origins';

const build = (server: Partial<ServerSettings>, url: string | null = null, publicUrl: string | null = null) => {
  useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, ...server });
  const settings = {
    getUrl: jest.fn(async () => url),
    getPublicInternetUrl: jest.fn(async () => publicUrl),
    isFirstTimeSetupAvailable: jest.fn(async () => true),
  };
  const service = new ApprovedOriginsService(settings as unknown as SettingsService);
  return { service, settings };
};
const req = (protocol: string, host: string | undefined) => ({ protocol, host }) as never;

// The Express that Nest serves requests with (v5), not the root package.
const nestExpress = (): (() => Express) =>
  require(require.resolve('express', { paths: [require.resolve('@nestjs/platform-express')] }));

describe('ApprovedOriginsService', () => {
  afterEach(() => useServerSettings(SERVER_SETTINGS_DEFAULTS));

  it('reduces URLs to origins and rejects non-http values', () => {
    expect(originOfUrl('https://app.example/some/path?x=1')).toBe('https://app.example');
    expect(originOfUrl('ftp://app.example')).toBeNull();
    expect(originOfUrl('nope')).toBeNull();
    expect(originOfUrl(null)).toBeNull();
  });

  it('keeps exact origins and reports wildcards, paths and garbage', () => {
    const invalid: string[] = [];
    const origins = parseTrustedOrigins(
      ['https://a.example', ' https://*.example', 'https://b.example/path', 'nonsense', ' ', 'http://c.example:8080/'],
      (entry) => invalid.push(entry),
    );
    expect(origins).toEqual(['https://a.example', 'http://c.example:8080']);
    expect(invalid).toEqual(['https://*.example', 'https://b.example/path', 'nonsense']);
  });

  it('approves the website address, the approved websites, the served origin and the application URLs', async () => {
    const { service } = build(
      {
        frontendUrl: 'https://frontend.example/app',
        trustedOrigins: ['https://extra.example'],
      },
      'https://settings.example/app',
      'https://settings-public.example',
    );
    for (const origin of [
      'https://frontend.example',
      'https://extra.example',
      'https://settings.example',
      'https://settings-public.example',
    ])
      expect(await service.isApproved(origin)).toBe(true);
    expect(await service.isApproved('https://served.example', req('https', 'served.example'))).toBe(true);
    expect(await service.isApproved('http://localhost:4201', req('http', 'localhost:4201'))).toBe(true);
  });

  it('rejects sibling hosts, other schemes and ports, "null" and missing origins', async () => {
    const { service } = build({}, 'https://attraccess.customer.com');
    for (const origin of [
      'https://help.customer.com',
      'http://attraccess.customer.com',
      'https://attraccess.customer.com:8443',
      'null',
      undefined,
    ])
      expect(await service.isApproved(origin, req('https', 'attraccess.customer.com'))).toBe(false);
  });

  it('has no served origin when the request has no host', () => {
    const { service } = build({});
    expect(service.servedOrigin(req('https', undefined))).toBeNull();
    expect(service.servedOrigin(req('https', 'app.example:443'))).toBe('https://app.example');
  });

  it('uses X-Forwarded-Host and -Proto, with the port, only when the hop is trusted', async () => {
    const { service } = build({});
    const servedVia = async (trustProxy: boolean | number) => {
      const app = nestExpress()();
      app.set('trust proxy', trustProxy);
      app.get('/', (r: Request, res) => res.send(service.servedOrigin(r)));
      const response = await request(app)
        .get('/')
        .set('Host', 'localhost:3000')
        .set('X-Forwarded-Host', 'app.example.com:8443, other')
        .set('X-Forwarded-Proto', 'https');
      return response.text;
    };
    expect(await servedVia(1)).toBe('https://app.example.com:8443');
    expect(await servedVia(false)).toBe('http://localhost:3000');
  });

  it('reads Settings URLs through on every check, so a changed URL applies on the next request', async () => {
    const { service, settings } = build({}, 'https://settings.example');
    expect(await service.isApproved('https://settings.example')).toBe(true);
    expect(await service.isApproved('https://other.example')).toBe(false);
    expect(settings.getUrl).toHaveBeenCalledTimes(2);

    settings.getUrl.mockResolvedValue('https://moved.example');
    expect(await service.isApproved('https://moved.example')).toBe(true);
    expect(await service.isApproved('https://settings.example')).toBe(false);
  });

  it('does not read the application URLs for approved websites or served origins', async () => {
    const { service, settings } = build({ trustedOrigins: ['https://url.example'] });
    await service.isApproved('https://url.example');
    await service.isApproved('https://served.example', req('https', 'served.example'));
    expect(settings.getUrl).not.toHaveBeenCalled();
  });

  it('fails closed for Settings URLs when Settings cannot be read', async () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { service, settings } = build({ trustedOrigins: ['https://url.example'] }, 'https://settings.example');
    settings.getUrl.mockRejectedValue(new Error('db down'));
    expect(await service.isApproved('https://settings.example')).toBe(false);
    expect(await service.isApproved('https://url.example')).toBe(true);
    expect(logged).toHaveBeenCalledTimes(1);

    // Backs off instead of reading (and logging) on every request while Settings is down.
    settings.getUrl.mockClear();
    expect(await service.isApproved('https://settings.example')).toBe(false);
    expect(settings.getUrl).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();

    settings.getUrl.mockResolvedValue('https://settings.example');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 5_001);
    expect(await service.isApproved('https://settings.example')).toBe(true);
    clock.mockRestore();
  });

  describe('the setup page behind an HTTPS proxy nobody configured yet', () => {
    const http = req('http', 'app.example');

    it('accepts the same host with either scheme while no user exists', async () => {
      const { service } = build({});
      expect(await service.isSetupPage('https://app.example', http)).toBe(true);
      expect(await service.isSetupPage('http://app.example', http)).toBe(true);
      for (const origin of ['https://evil.example', 'https://app.example:8443', 'null'])
        expect(await service.isSetupPage(origin, http)).toBe(false);
    });

    it('ends for good with the first user', async () => {
      const { service, settings } = build({});
      settings.isFirstTimeSetupAvailable.mockResolvedValue(false);
      expect(await service.isSetupPage('https://app.example', http)).toBe(false);
      settings.isFirstTimeSetupAvailable.mockResolvedValue(true);
      expect(await service.isSetupPage('https://app.example', http)).toBe(false);
      expect(settings.isFirstTimeSetupAvailable).toHaveBeenCalledTimes(1);
    });
  });
});
