import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

/** Only a browser session is "web"; API-token and MCP clients are programmatic. */
export function releaseOriginOf(user: Pick<AuthenticatedUser, 'authenticationMethod'>): 'web' | 'api' {
  return user.authenticationMethod === undefined || user.authenticationMethod === 'session' ? 'web' : 'api';
}
