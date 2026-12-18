import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { createServer, request } from 'node:https';
import type { AddressInfo } from 'node:net';
import {
  DERIVED_TLS_DEFAULT_HOSTS,
  derivedTlsHosts,
  deriveSidecarCaCertificate,
  deriveSidecarTlsIdentity,
} from './tls-identity';

const TOKEN = 'derived-tls-test-token-0123456789abcdef0123';
const OTHER = 'another-derived-tls-token-0123456789abcdef01';

const certificates = (chain: string): string[] =>
  chain.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----\n/g) ?? [];

/** GET / over HTTPS to 127.0.0.1, presenting `servername`, trusting only `ca`. Resolves the status or the error code. */
async function fetchWith(identity: ReturnType<typeof deriveSidecarTlsIdentity>, servername: string, ca: string) {
  const server = createServer({ cert: identity.certificateChain, key: identity.privateKey }, (_req, res) =>
    res.end('ok'),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    return await new Promise<string>((resolve) => {
      const req = request({ host: '127.0.0.1', port, servername, ca, agent: false }, (res) => {
        res.resume();
        resolve(`status ${res.statusCode}`);
      });
      req.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
      req.end();
    });
  } finally {
    server.close();
  }
}

describe('derived sidecar TLS identity', () => {
  it('is byte-identical for the same token and hosts, in any order and case', () => {
    const first = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal', 'matter.lan']);
    const again = deriveSidecarTlsIdentity(TOKEN, ['Matter.LAN.', 'host.docker.internal', 'matter.lan']);
    expect(again).toEqual(first);
    expect(deriveSidecarCaCertificate(TOKEN)).toBe(first.caCertificate);
  });

  it('changes completely with the token', () => {
    const first = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal']);
    const other = deriveSidecarTlsIdentity(OTHER, ['host.docker.internal']);
    expect(other.caCertificate).not.toBe(first.caCertificate);
    expect(other.privateKey).not.toBe(first.privateKey);
    expect(new X509Certificate(other.caCertificate).publicKey.export({ type: 'spki', format: 'der' })).not.toEqual(
      new X509Certificate(first.caCertificate).publicKey.export({ type: 'spki', format: 'der' }),
    );
  });

  it('keeps the CA when only the hosts change, so a client deriving the CA still trusts the server', () => {
    const first = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal']);
    const other = deriveSidecarTlsIdentity(TOKEN, ['matter.lan']);
    expect(other.caCertificate).toBe(first.caCertificate);
    expect(certificates(other.certificateChain)[0]).not.toBe(certificates(first.certificateChain)[0]);
  });

  it('issues a server certificate for the hosts plus loopback, signed by a CA that only signs it', () => {
    const identity = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal', '192.168.1.20', '[fd00::1]']);
    const [server, ca] = certificates(identity.certificateChain).map((pem) => new X509Certificate(pem));
    expect(certificates(identity.certificateChain)[1]).toBe(identity.caCertificate);
    expect(ca.ca).toBe(true);
    expect(ca.verify(ca.publicKey)).toBe(true);
    expect(server.ca).toBe(false);
    expect(server.checkIssued(ca)).toBe(true);
    expect(server.verify(ca.publicKey)).toBe(true);
    for (const host of ['host.docker.internal', 'localhost']) expect(server.checkHost(host)).toBe(host);
    for (const ip of ['127.0.0.1', '192.168.1.20', 'fd00::1']) expect(server.checkIP(ip)).toBe(ip);
    expect(server.checkHost('evil.example')).toBeUndefined();
    expect(server.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);
    expect(new Date(server.validTo).getUTCFullYear()).toBe(9999);
    expect(new Date(server.validFrom).getTime()).toBeLessThan(Date.now());
    // The private key belongs to the server certificate, not to the CA.
    expect(createPublicKey(createPrivateKey(identity.privateKey)).export({ type: 'spki', format: 'der' })).toEqual(
      server.publicKey.export({ type: 'spki', format: 'der' }),
    );
  });

  it('encodes IPv6 forms, including an embedded IPv4 tail', () => {
    const identity = deriveSidecarTlsIdentity(TOKEN, ['::ffff:10.0.0.1', '2001:db8::', 'fe80::1%eth0']);
    const server = new X509Certificate(certificates(identity.certificateChain)[0]);
    expect(server.checkIP('::ffff:10.0.0.1')).toBeDefined();
    expect(server.checkIP('2001:db8::')).toBeDefined();
    expect(server.checkIP('fe80::1')).toBeDefined();
  });

  it('never contains the token in any form it hands out', () => {
    const identity = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal']);
    const material = [identity.certificateChain, identity.caCertificate, identity.privateKey];
    for (const pem of material) {
      expect(pem).not.toContain(TOKEN);
      const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
      expect(der.includes(Buffer.from(TOKEN))).toBe(false);
    }
  });

  it('refuses an empty token', () => {
    expect(() => deriveSidecarCaCertificate('')).toThrow('A service token is required');
  });

  it('lists the defaults once and sorted', () => {
    expect(derivedTlsHosts([' localhost ', 'B.example.', ''])).toEqual(['127.0.0.1', 'b.example', 'localhost']);
    expect(DERIVED_TLS_DEFAULT_HOSTS).toEqual(['localhost', '127.0.0.1']);
  });

  it('serves TLS that a client verifies with the derived CA, and rejects a wrong token or host', async () => {
    const identity = deriveSidecarTlsIdentity(TOKEN, ['host.docker.internal']);
    await expect(fetchWith(identity, 'host.docker.internal', deriveSidecarCaCertificate(TOKEN))).resolves.toBe(
      'status 200',
    );
    await expect(fetchWith(identity, 'host.docker.internal', deriveSidecarCaCertificate(OTHER))).resolves.toBe(
      'SELF_SIGNED_CERT_IN_CHAIN',
    );
    await expect(fetchWith(identity, 'evil.example', deriveSidecarCaCertificate(TOKEN))).resolves.toBe(
      'ERR_TLS_CERT_ALTNAME_INVALID',
    );
  });
});
