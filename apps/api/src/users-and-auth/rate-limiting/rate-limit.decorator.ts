import { SetMetadata } from '@nestjs/common';
import type { RateLimitScope } from './brute-force-policy';

export const AUTH_RATE_LIMIT_METADATA = 'auth_rate_limit_scope';
export const AUTH_RATE_LIMIT_OPTIONS_METADATA = 'auth_rate_limit_options';

export interface AuthRateLimitOptions {
  clearFailuresOnSuccess?: boolean;
  /** Count a failure only toward the address's overall limit, not toward its stricter one or an account's lockout. */
  countAddressOnly?: boolean;
}

export const AuthRateLimit = (scope: RateLimitScope, options: AuthRateLimitOptions = {}): MethodDecorator => {
  const setScope = SetMetadata(AUTH_RATE_LIMIT_METADATA, scope);
  const setOptions = SetMetadata(AUTH_RATE_LIMIT_OPTIONS_METADATA, options);

  return (target, propertyKey, descriptor) => {
    setScope(target, propertyKey, descriptor);
    setOptions(target, propertyKey, descriptor);
  };
};
