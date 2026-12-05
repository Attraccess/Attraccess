import type { FilterKey } from './types';

/** The URL params each user filter keeps its condition and values in. */
export const FILTER_PARAMS: Readonly<Record<FilterKey, readonly string[]>> = {
  role: ['roleId', 'excludeRoleId', 'roleMatch', 'roleOperator'],
  emailVerified: ['emailVerified'],
  ssoProvider: [
    'ssoProviderId',
    'excludeSsoProviderId',
    'ssoProviderNone',
    'hasSsoProvider',
    'ssoProviderMatch',
    'ssoProviderOperator',
  ],
};

/** Drops one filter's params, or every filter's params and the list of added filters without one. */
export function clearUserFilterParams(params: URLSearchParams, filter?: FilterKey): void {
  const filters = filter ? [filter] : (Object.keys(FILTER_PARAMS) as FilterKey[]);
  for (const key of filters) for (const param of FILTER_PARAMS[key]) params.delete(param);
  if (!filter) params.delete('filter');
}
