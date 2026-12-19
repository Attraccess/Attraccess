import {
  ExecutionContext,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DualAuthGuard, REQUIRES_AUTH_KEY } from '@attraccess/plugins-backend-sdk';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { LicenseRefusedException } from './license-refused.exception';
import { Reflector } from '@nestjs/core';
import { LicenseGuard, REQUIRE_LICENSE_MODULE_KEY, SKIP_LICENSE_CHECK_KEY } from './license.guard';
import { LicenseError, LicenseModuleType, LicenseService } from './license.service';

function makeContext(handlerMeta: Record<string, unknown>, classMeta: Record<string, unknown> = {}): ExecutionContext {
  return {
    getHandler: () => handlerMeta,
    getClass: () => classMeta,
  } as unknown as ExecutionContext;
}

describe('LicenseGuard', () => {
  let guard: LicenseGuard;
  let licenseService: { verifyLicense: jest.Mock };
  let reflector: Reflector;

  beforeEach(() => {
    licenseService = { verifyLicense: jest.fn().mockResolvedValue({ valid: true }) };
    reflector = new Reflector();
    guard = new LicenseGuard(licenseService as unknown as LicenseService, reflector);
  });

  it('allows when no module metadata is set', async () => {
    const ctx = makeContext({});
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(licenseService.verifyLicense).not.toHaveBeenCalled();
  });

  it('allows when SkipLicenseCheck is set on handler', async () => {
    const handler = {};
    Reflect.defineMetadata(SKIP_LICENSE_CHECK_KEY, true, handler);
    Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.BILLING, handler);
    const ctx = makeContext(handler);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(licenseService.verifyLicense).not.toHaveBeenCalled();
  });

  it('calls verifyLicense with the required module', async () => {
    const handler = {};
    Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.SSO, handler);
    const ctx = makeContext(handler);
    await guard.canActivate(ctx);
    expect(licenseService.verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.SSO] });
  });

  describe('sign-in before the license (ATT-1536)', () => {
    let signIn: jest.SpyInstance;

    beforeEach(() => {
      signIn = jest.spyOn(DualAuthGuard.prototype, 'canActivate');
    });
    afterEach(() => jest.restoreAllMocks());

    const gated = (handlerMeta: Record<string, unknown> = {}, classMeta: Record<string, unknown> = {}) => {
      Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.ATTRACTAP, classMeta);
      return makeContext(handlerMeta, classMeta);
    };

    it('answers 401 to a caller who is not signed in, without checking the license', async () => {
      signIn.mockRejectedValue(new UnauthorizedException('Authentication required'));
      const handler = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, handler);
      const ctx = gated(handler);

      await expect(guard.canActivate(ctx)).rejects.toThrow(new UnauthorizedException('Authentication required'));
      expect(signIn).toHaveBeenCalledWith(ctx);
      expect(licenseService.verifyLicense).not.toHaveBeenCalled();
    });

    it('checks the license once the caller is signed in (sign-in marker on the handler)', async () => {
      signIn.mockResolvedValue(true);
      const handler = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, handler);

      await expect(guard.canActivate(gated(handler))).resolves.toBe(true);
      expect(signIn).toHaveBeenCalledTimes(1);
      expect(licenseService.verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.ATTRACTAP] });
    });

    it('passes a server-side sign-in failure (503) through unchanged', async () => {
      const unavailable = new ServiceUnavailableException('Session store unavailable');
      signIn.mockRejectedValue(unavailable);
      const handler = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, handler);

      await expect(guard.canActivate(gated(handler))).rejects.toBe(unavailable);
      expect(licenseService.verifyLicense).not.toHaveBeenCalled();
    });

    it('signs in first for a sign-in marker on the class', async () => {
      signIn.mockRejectedValue(new UnauthorizedException('Authentication required'));
      const classMeta = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, classMeta);

      await expect(guard.canActivate(gated({}, classMeta))).rejects.toBeInstanceOf(UnauthorizedException);
      expect(licenseService.verifyLicense).not.toHaveBeenCalled();
    });

    it('still refuses a signed-in caller with the license refusal', async () => {
      jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
      signIn.mockResolvedValue(true);
      licenseService.verifyLicense.mockRejectedValue(
        new LicenseError('LICENSE_KEY_NOT_CONFIGURED', LicenseRefusalCode.KeyNotConfigured),
      );
      const handler = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, handler);

      await expect(guard.canActivate(gated(handler))).rejects.toBeInstanceOf(LicenseRefusedException);
    });

    it('checks the license without signing in on a route without the sign-in marker', async () => {
      await expect(guard.canActivate(gated())).resolves.toBe(true);
      expect(signIn).not.toHaveBeenCalled();
      expect(licenseService.verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.ATTRACTAP] });
    });

    it('does not sign in on a SkipLicenseCheck route', async () => {
      const handler = {};
      Reflect.defineMetadata(REQUIRES_AUTH_KEY, true, handler);
      Reflect.defineMetadata(SKIP_LICENSE_CHECK_KEY, true, handler);

      await expect(guard.canActivate(gated(handler))).resolves.toBe(true);
      expect(signIn).not.toHaveBeenCalled();
    });
  });

  describe('license refusals', () => {
    beforeEach(() => jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined));
    afterEach(() => jest.restoreAllMocks());

    const refusal = async (error: LicenseError) => {
      const handler = {};
      Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.ATTRACTAP, handler);
      licenseService.verifyLicense.mockRejectedValue(error);
      const thrown = await guard.canActivate(makeContext(handler)).catch((caught: unknown) => caught);
      expect(thrown).toBeInstanceOf(LicenseRefusedException);
      return (thrown as LicenseRefusedException).getResponse();
    };

    it('reports a missing key as LICENSE_KEY_NOT_CONFIGURED, not as a missing module', async () => {
      const body = await refusal(new LicenseError('LICENSE_KEY_NOT_CONFIGURED', LicenseRefusalCode.KeyNotConfigured));
      expect(body).toEqual({
        statusCode: 403,
        error: 'Forbidden',
        code: LicenseRefusalCode.KeyNotConfigured,
        message: LicenseRefusalCode.KeyNotConfigured,
        description: expect.stringContaining('No license key'),
      });
    });

    it('reports an invalid key as LICENSE_NOT_VALID without the verifier reason', async () => {
      const body = await refusal(new LicenseError('Bad signature', LicenseRefusalCode.NotValid));
      expect(body).toMatchObject({ code: LicenseRefusalCode.NotValid, message: LicenseRefusalCode.NotValid });
      expect(JSON.stringify(body)).not.toContain('Bad signature');
    });

    it('reports a valid license without the module as LICENSE_MODULE_MISSING with the module', async () => {
      const body = await refusal(
        new LicenseError(
          'Trying to use module(s) that are not included in the license: attractap',
          LicenseRefusalCode.ModuleMissing,
          {
            modules: ['attractap'],
          },
        ),
      );
      expect(body).toMatchObject({ code: LicenseRefusalCode.ModuleMissing, modules: ['attractap'] });
    });

    it('reports a reached limit as LICENSE_USAGE_LIMIT_REACHED with the limit name', async () => {
      const body = await refusal(
        new LicenseError('Trying to use more than the allowed amount of users', LicenseRefusalCode.UsageLimitReached, {
          usageLimits: ['users'],
        }),
      );
      expect(body).toMatchObject({ code: LicenseRefusalCode.UsageLimitReached, usageLimits: ['users'] });
    });
  });

  it('still fails closed with a plain 403 when the check fails for another reason', async () => {
    const handler = {};
    Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.ATTRACTAP, handler);
    licenseService.verifyLicense.mockRejectedValue(new Error('database down'));
    const thrown = await guard.canActivate(makeContext(handler)).catch((caught: unknown) => caught);
    expect(thrown).toBeInstanceOf(ForbiddenException);
    expect(thrown).not.toBeInstanceOf(LicenseRefusedException);
  });

  it('reads module from class metadata when handler has none', async () => {
    const cls = {};
    Reflect.defineMetadata(REQUIRE_LICENSE_MODULE_KEY, LicenseModuleType.MAINTENANCE, cls);
    const ctx = makeContext({}, cls);
    await guard.canActivate(ctx);
    expect(licenseService.verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.MAINTENANCE] });
  });
});
