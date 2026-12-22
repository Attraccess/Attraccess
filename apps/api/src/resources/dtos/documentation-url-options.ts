import type { IsUrl } from 'class-validator';

/** Documentation links are full http(s) addresses. Hosts without a dot (`http://wiki/manual`) are fine on an intranet. */
export const DOCUMENTATION_URL_OPTIONS: Parameters<typeof IsUrl>[0] = {
  protocols: ['http', 'https'],
  require_protocol: true,
  require_tld: false,
};
