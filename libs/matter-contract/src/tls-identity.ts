import { createHash, createPrivateKey, createPublicKey, hkdfSync, scryptSync, sign, type KeyObject } from 'node:crypto';
import { isIP } from 'node:net';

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
/**
 * scrypt cost: 16 MiB and roughly 25 ms on a laptop, 150 ms on a Raspberry Pi 4, paid once per process start (and per
 * container health check). Changing it changes every derived certificate, so sidecar and plugin must agree.
 */
const SCRYPT = { N: 2 ** 14, r: 8, p: 1 } as const;

const CA_LABEL = 'ca-key';
const SERVER_LABEL = 'server-key';
const CA_NAME = 'Attraccess Matter sidecar CA (derived from the service token)';
const SERVER_NAME = 'Attraccess Matter sidecar';
/** Host names the server certificate always covers, for loopback health checks and same-host clients. */
export const DERIVED_TLS_DEFAULT_HOSTS: readonly string[] = ['localhost', '127.0.0.1'];
// The certificates do not expire: the validity is fixed so the bytes never depend on the clock. 2025-01-01 is safely
// in the past; 9999-12-31 is RFC 5280's "no well-defined expiration date".
const NOT_BEFORE = '250101000000Z';
const NOT_AFTER = '99991231235959Z';

export type DerivedTlsIdentity = {
  /** PEM: the server certificate followed by the CA certificate. */
  certificateChain: string;
  /** PEM (PKCS #8): the server certificate's private key. */
  privateKey: string;
  /** PEM: the CA certificate, the one a client trusts. */
  caCertificate: string;
};

// --- DER encoding: just what two certificates need. ---

function encodeLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

const tlv = (tag: number, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), encodeLength(body.length), body]);
};
const sequence = (...content: Buffer[]) => tlv(0x30, ...content);
const set = (...content: Buffer[]) => tlv(0x31, ...content);
const octetString = (content: Buffer) => tlv(0x04, content);
const bitString = (content: Buffer, unusedBits = 0) => tlv(0x03, Buffer.from([unusedBits]), content);
const explicit = (tagNumber: number, content: Buffer) => tlv(0xa0 | tagNumber, content);
const TRUE = Buffer.from([0x01, 0x01, 0xff]);

/** A positive INTEGER from big-endian bytes, with a leading zero when the top bit is set. */
function positiveInteger(bytes: Buffer): Buffer {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const trimmed = bytes.subarray(start);
  return tlv(0x02, trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : trimmed);
}

const OID = {
  ed25519: Buffer.from('06032b6570', 'hex'),
  commonName: Buffer.from('0603550403', 'hex'),
  subjectKeyIdentifier: Buffer.from('0603551d0e', 'hex'),
  keyUsage: Buffer.from('0603551d0f', 'hex'),
  subjectAltName: Buffer.from('0603551d11', 'hex'),
  basicConstraints: Buffer.from('0603551d13', 'hex'),
  authorityKeyIdentifier: Buffer.from('0603551d23', 'hex'),
  extKeyUsage: Buffer.from('0603551d25', 'hex'),
  serverAuth: Buffer.from('06082b06010505070301', 'hex'),
};

const algorithm = sequence(OID.ed25519);
const name = (commonName: string) =>
  sequence(set(sequence(OID.commonName, tlv(0x0c, Buffer.from(commonName, 'utf8')))));
const extension = (oid: Buffer, critical: boolean, value: Buffer) =>
  sequence(oid, ...(critical ? [TRUE] : []), octetString(value));

/** One certificate as PEM. */
function pem(der: Buffer): string {
  const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

// --- Keys ---

/** PKCS #8 prefix of an Ed25519 private key; the 32-byte seed follows (RFC 8410). */
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** The memory-hard root key both certificate keys are expanded from. */
function rootKey(token: string): Buffer {
  if (token.length === 0) throw new Error('A service token is required to derive the TLS identity.');
  return scryptSync(Buffer.from(token, 'utf8'), DERIVED_TLS_SALT, 32, SCRYPT);
}

function deriveKey(root: Buffer, label: string): { privateKey: KeyObject; spki: Buffer; keyId: Buffer } {
  const seed = Buffer.from(hkdfSync('sha256', root, DERIVED_TLS_SALT, label, 32));
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  // RFC 5280 method 1: SHA-1 of the public key bits (the 32 raw key bytes end the SPKI).
  const keyId = createHash('sha1')
    .update(spki.subarray(spki.length - 32))
    .digest();
  return { privateKey, spki, keyId };
}

/** A deterministic, positive, 16-byte serial number. */
function serialNumber(spki: Buffer, label: string): Buffer {
  const digest = createHash('sha256').update(DERIVED_TLS_SALT).update(label).update(spki).digest().subarray(0, 16);
  digest[0] = (digest[0] & 0x7f) | 0x01;
  return positiveInteger(digest);
}

function certificate(options: {
  label: string;
  subject: string;
  issuer: string;
  subjectKey: { spki: Buffer; keyId: Buffer };
  issuerKey: { privateKey: KeyObject; keyId: Buffer };
  extensions: Buffer[];
}): Buffer {
  const tbs = sequence(
    explicit(0, positiveInteger(Buffer.from([2]))),
    serialNumber(options.subjectKey.spki, options.label),
    algorithm,
    name(options.issuer),
    sequence(tlv(0x17, Buffer.from(NOT_BEFORE, 'ascii')), tlv(0x18, Buffer.from(NOT_AFTER, 'ascii'))),
    name(options.subject),
    options.subjectKey.spki,
    explicit(
      3,
      sequence(
        ...options.extensions,
        extension(OID.subjectKeyIdentifier, false, octetString(options.subjectKey.keyId)),
        extension(OID.authorityKeyIdentifier, false, sequence(tlv(0x80, options.issuerKey.keyId))),
      ),
    ),
  );
  return sequence(tbs, algorithm, bitString(sign(null, tbs, options.issuerKey.privateKey)));
}

function caCertificateDer(root: Buffer): { der: Buffer; key: ReturnType<typeof deriveKey> } {
  const key = deriveKey(root, CA_LABEL);
  const der = certificate({
    label: CA_LABEL,
    subject: CA_NAME,
    issuer: CA_NAME,
    subjectKey: key,
    issuerKey: key,
    extensions: [
      // CA, and only for the one server certificate below it.
      extension(OID.basicConstraints, true, sequence(TRUE, positiveInteger(Buffer.from([0])))),
      // keyCertSign and cRLSign.
      extension(OID.keyUsage, true, bitString(Buffer.from([0x06]), 1)),
    ],
  });
  return { der, key };
}

/** A SAN entry: an IP address (v4 or v6, brackets allowed) or a DNS name. */
function generalName(host: string): Buffer {
  const bare = host.replace(/^\[|\]$/g, '');
  const family = isIP(bare);
  if (family === 4) return tlv(0x87, Buffer.from(bare.split('.').map(Number)));
  if (family === 6) return tlv(0x87, ipv6Bytes(bare));
  return tlv(0x82, Buffer.from(bare.toLowerCase(), 'ascii'));
}

function ipv6Bytes(address: string): Buffer {
  let text = address.split('%')[0];
  // An embedded IPv4 tail (::ffff:1.2.3.4) becomes two hex groups.
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4[1].split('.').map(Number);
    text = text.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.includes('::') ? text.split('::') : [text, undefined];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  const bytes = Buffer.alloc(16);
  groups.forEach((group, index) => bytes.writeUInt16BE(parseInt(group, 16), index * 2));
  return bytes;
}

/** The host names a derived server certificate covers: the given ones plus the defaults, lowercase, sorted, unique. */
export function derivedTlsHosts(hosts: readonly string[]): string[] {
  const all = [...hosts, ...DERIVED_TLS_DEFAULT_HOSTS].map((host) => host.trim().toLowerCase().replace(/\.$/, ''));
  return [...new Set(all.filter((host) => host !== ''))].sort();
}

/** The CA certificate (PEM) a client trusts for a sidecar that derives its TLS identity from this token. */
export function deriveSidecarCaCertificate(token: string): string {
  return pem(caCertificateDer(rootKey(token)).der);
}

/**
 * The sidecar's full TLS identity for this token: a server certificate for `hosts` (plus localhost and 127.0.0.1)
 * signed by the derived CA, its private key, and the CA certificate.
 */
export function deriveSidecarTlsIdentity(token: string, hosts: readonly string[]): DerivedTlsIdentity {
  const root = rootKey(token);
  const ca = caCertificateDer(root);
  const server = deriveKey(root, SERVER_LABEL);
  const serverDer = certificate({
    label: SERVER_LABEL,
    subject: SERVER_NAME,
    issuer: CA_NAME,
    subjectKey: server,
    issuerKey: ca.key,
    extensions: [
      extension(OID.basicConstraints, true, sequence()),
      // digitalSignature.
      extension(OID.keyUsage, true, bitString(Buffer.from([0x80]), 7)),
      extension(OID.extKeyUsage, false, sequence(OID.serverAuth)),
      extension(OID.subjectAltName, false, sequence(...derivedTlsHosts(hosts).map(generalName))),
    ],
  });
  return {
    certificateChain: pem(serverDer) + pem(ca.der),
    privateKey: server.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    caCertificate: pem(ca.der),
  };
}
