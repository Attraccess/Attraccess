import { HttpStatus } from '@nestjs/common';
import { LicenseRefusalCode, isLicenseRefusalCode } from '@attraccess/application-models';
import { LicenseRefusedException, LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from './license-refused.exception';
import { LicenseError } from './license.service';

describe('LicenseRefusedException', () => {
  it.each([
    [new LicenseError('LICENSE_KEY_NOT_CONFIGURED', LicenseRefusalCode.KeyNotConfigured), {}],
    [new LicenseError('Expired', LicenseRefusalCode.NotValid), {}],
    [
      new LicenseError('missing', LicenseRefusalCode.ModuleMissing, { modules: ['sso', 'billing'] }),
      { modules: ['sso', 'billing'] },
    ],
    [
      new LicenseError('limit', LicenseRefusalCode.UsageLimitReached, { usageLimits: ['resources'] }),
      { usageLimits: ['resources'] },
    ],
  ])('answers %s with a 403 carrying its code and details only', (error, details) => {
    const exception = new LicenseRefusedException(error);
    expect(exception.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(exception.getResponse()).toEqual({
      statusCode: 403,
      error: 'Forbidden',
      code: error.code,
      message: error.code,
      description: expect.any(String),
      ...details,
    });
  });

  it('never puts the free-text reason into the body', () => {
    const body = new LicenseRefusedException(
      new LicenseError('Bad signature for key abc123', LicenseRefusalCode.NotValid),
    ).getResponse();
    expect(JSON.stringify(body)).not.toContain('abc123');
    expect(JSON.stringify(body)).not.toContain('Bad signature');
  });

  it('names the module and limit in the English description', () => {
    expect(
      new LicenseRefusedException(
        new LicenseError('x', LicenseRefusalCode.ModuleMissing, { modules: ['sso'] }),
      ).getResponse(),
    ).toMatchObject({ description: expect.stringContaining('sso') });
    expect(
      new LicenseRefusedException(
        new LicenseError('x', LicenseRefusalCode.UsageLimitReached, { usageLimits: ['users'] }),
      ).getResponse(),
    ).toMatchObject({ description: expect.stringContaining('users') });
  });

  it('defaults a LicenseError without a code to LICENSE_NOT_VALID', () => {
    expect(new LicenseError('anything').code).toBe(LicenseRefusalCode.NotValid);
  });

  it('documents every code in the OpenAPI description', () => {
    for (const code of Object.values(LicenseRefusalCode)) {
      expect(LICENSE_REFUSAL_RESPONSE_DESCRIPTION).toContain(code);
      expect(isLicenseRefusalCode(code)).toBe(true);
    }
    expect(isLicenseRefusalCode('LICENSE_KEY_INVALID')).toBe(false);
    expect(isLicenseRefusalCode(undefined)).toBe(false);
  });
});
