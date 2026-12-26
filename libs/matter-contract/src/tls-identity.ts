import {
  deriveCaCertificate,
  deriveTlsIdentity,
  type DerivedTlsBrand,
  type DerivedTlsIdentity,
} from '@attraccess/sidecar-transport';

/**
 * The TLS identity a sidecar derives from its service token when no certificate files are configured (ATT-1000).
 *
 * Both sides derive it through this one module, so they always agree:
 * - The sidecar serves a server certificate for its allowed host names, signed by a CA certificate.
 * - The plugin, given the same token, derives only the CA certificate and trusts it as a CA. The usual X.509 checks
 *   (chain, validity, host name) stay on, so no custom verification code is needed and nothing is turned off.
 *
 * Keys are Ed25519. The token first goes through scrypt (memory-hard, with a fixed domain-separation salt), then
 * HKDF-SHA256 expands that into one seed per key, each with its own label. The certificate is sent to every client
 * before authentication, so its public keys let anyone on the network test token guesses offline; scrypt makes each
 * guess expensive (a generated token is out of reach either way, a hand-typed passphrase would not be without it).
 * Both steps are one-way, so the keys and certificates reveal nothing about the token. Ed25519 signatures are
 * deterministic, so the same token (and, for the server certificate, the same host names) always yields byte-identical
 * certificates: the sidecar stays stateless, restarts keep the certificate, and a new token gives a new one.
 *
 * Anyone who knows the token can derive the CA key and impersonate the sidecar. That is no new exposure: the token
 * already grants full access to the sidecar. Protect the token like a private key.
 */

/** Domain-separation salt for scrypt and HKDF. Changing it changes every derived certificate. */
export const DERIVED_TLS_SALT = 'attraccess/matter-sidecar/derived-tls/v1';
const BRAND: DerivedTlsBrand = {
  salt: DERIVED_TLS_SALT,
  caName: 'Attraccess Matter sidecar CA (derived from the service token)',
  serverName: 'Attraccess Matter sidecar',
};

export { DERIVED_TLS_DEFAULT_HOSTS, derivedTlsHosts, type DerivedTlsIdentity } from '@attraccess/sidecar-transport';

/** The CA certificate (PEM) a client trusts for a sidecar that derives its TLS identity from this token. */
export function deriveSidecarCaCertificate(token: string): string {
  return deriveCaCertificate(BRAND, token);
}

/**
 * The sidecar's full TLS identity for this token: a server certificate for `hosts` (plus localhost and 127.0.0.1)
 * signed by the derived CA, its private key, and the CA certificate.
 */
export function deriveSidecarTlsIdentity(token: string, hosts: readonly string[]): DerivedTlsIdentity {
  return deriveTlsIdentity(BRAND, token, hosts);
}
