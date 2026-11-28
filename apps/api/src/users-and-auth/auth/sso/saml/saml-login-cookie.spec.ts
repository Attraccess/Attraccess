import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { SamlLoginCookie } from './saml-login-cookie';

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
  const cookie = new SamlLoginCookie({ get: () => ({ AUTH_SESSION_SECRET: 'secret' }) } as unknown as ConfigService);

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
