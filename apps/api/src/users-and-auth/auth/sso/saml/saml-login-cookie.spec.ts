import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { SamlLoginCookie } from './saml-login-cookie';
import { cookieSigningSecret } from '../../../../main-secret/main-secret';
import { SignedCookieValue } from '../signed-cookie-value';

/** Just enough of an Express response to keep Set-Cookie headers the way Express does. */
function fakeResponse(existing: string[] = []) {
  const headers = new Map<string, string[]>();
  if (existing.length) headers.set('set-cookie', [...existing]);
  const res = {
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    setHeader: (name: string, value: string[]) => headers.set(name.toLowerCase(), value),
    removeHeader: (name: string) => headers.delete(name.toLowerCase()),
    cookie: (name: string, value: string) => {
      headers.set('set-cookie', [...(headers.get('set-cookie') ?? []), `${name}=${value}; Path=/`]);
      return res;
    },
  };
  return { res: res as unknown as Response, setCookies: () => headers.get('set-cookie') };
}

describe('SamlLoginCookie.withdraw', () => {
  const cookie = new SamlLoginCookie({ get: () => ({ MAIN_SECRET: 'secret' }) } as unknown as ConfigService);

  it('takes back the cookie a failed start added, so the browser keeps the sign-in it had', () => {
    const { res, setCookies } = fakeResponse();
    cookie.start(res, 1, 'https://app.example.test/');
    expect(setCookies()).toEqual([expect.stringMatching(/^__Host-saml-login=/)]);

    cookie.withdraw(res);

    expect(setCookies()).toBeUndefined();
  });

  it('leaves other cookies on the response alone', () => {
    const { res, setCookies } = fakeResponse(['other=1; Path=/']);
    cookie.start(res, 1, 'https://app.example.test/');

    cookie.withdraw(res);

    expect(setCookies()).toEqual(['other=1; Path=/']);
  });

  it('does nothing when no cookie was set', () => {
    const { res, setCookies } = fakeResponse();
    expect(() => cookie.withdraw(res)).not.toThrow();
    expect(setCookies()).toBeUndefined();
  });
});

describe('SamlLoginCookie.take', () => {
  const cookie = new SamlLoginCookie({ get: () => ({ MAIN_SECRET: 'secret' }) } as unknown as ConfigService);
  const take = (value: unknown) =>
    cookie.take(
      { cookies: { [SamlLoginCookie.NAME]: value } } as unknown as Request,
      {
        clearCookie: jest.fn(),
      } as unknown as Response,
    );
  const valid = {
    providerId: 1,
    requestId: '_id',
    relayState: 'handle',
    redirectTo: 'https://app.example.test/',
    expiresAt: Date.now() + 60_000,
  };

  it('returns the sign-in a correctly signed cookie names', () => {
    expect(take(new SignedCookieValue(cookieSigningSecret('secret')).sign(valid))).toEqual(valid);
  });

  it.each([
    ['a field of the wrong type', { ...valid, providerId: '1' }],
    ['a missing field', { ...valid, requestId: undefined }],
    ['null', null],
    ['a string', 'state'],
  ])('refuses a correctly signed cookie with %s', (_name, payload) => {
    expect(take(new SignedCookieValue(cookieSigningSecret('secret')).sign(payload))).toBeNull();
  });
});
