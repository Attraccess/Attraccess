import { AUTHENTICATION_METHODS, type AuthenticationMethod } from '@attraccess/application-models';
import { releaseOriginOf } from './release-origin';

describe('releaseOriginOf', () => {
  const expected: Record<AuthenticationMethod, 'web' | 'api'> = {
    session: 'web',
    'api-token': 'api',
    'mcp-oauth': 'api',
  };

  const cases: [AuthenticationMethod | undefined, 'web' | 'api'][] = [
    [undefined, 'web'],
    ...AUTHENTICATION_METHODS.map((method): [AuthenticationMethod, 'web' | 'api'] => [method, expected[method]]),
  ];

  it.each(cases)('counts a request authenticated by %s as %s', (authenticationMethod, origin) => {
    expect(releaseOriginOf({ authenticationMethod })).toBe(origin);
  });
});
