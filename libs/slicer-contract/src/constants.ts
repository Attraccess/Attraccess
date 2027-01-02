// What the 3D Printers plugin and the slicer sidecar agree on. The sidecar is stateless: every slice carries the
// plate, the profiles and the limits.
import { deriveCaCertificate, deriveTlsIdentity, type DerivedTlsBrand } from '@attraccess/sidecar-transport';

/** Raise the major number for a change one side cannot follow. */
export const SLICER_CONTRACT_VERSION = '1.1';
export const SLICER_DEFAULT_PORT = 8582;

export const SLICER_PATHS = {
  live: '/health/live',
  version: '/version',
  profiles: '/profiles',
  options: '/profiles/options',
  resolve: '/profiles/resolve',
  slice: '/slice',
} as const;

/** Query parameter of `options` (since 1.1): comma-separated profile keys whose values each profile comes with. */
export const OPTION_KEYS_PARAM = 'keys';

/** Response header of a slice: URI-encoded JSON array of the slicer's warnings. */
export const WARNINGS_HEADER = 'x-slicer-warnings';

export const SLICER_TLS: DerivedTlsBrand = {
  salt: 'attraccess/slicer-sidecar/derived-tls/v1',
  caName: 'Attraccess slicer sidecar CA (derived from the service token)',
  serverName: 'Attraccess slicer sidecar',
};

export const slicerCaCertificate = (token: string): string => deriveCaCertificate(SLICER_TLS, token);
export const slicerTlsIdentity = (token: string, hosts: readonly string[]) =>
  deriveTlsIdentity(SLICER_TLS, token, hosts);

export const isCompatibleContract = (version: string): boolean =>
  version.split('.')[0] === SLICER_CONTRACT_VERSION.split('.')[0];
