import { X509Certificate } from 'node:crypto';
import { bearerToken, bearerTokenMatches, isLoopbackHost, normaliseAllowedHost, tokenMatcher } from './access';
import { deriveCaCertificate, derivedTlsHosts, deriveTlsIdentity } from './derived-tls';

const TOKEN = 'a'.repeat(48);

describe('who may talk to a sidecar', () => {
  it('accepts only the bearer token of the list', () => {
    expect(bearerTokenMatches(`Bearer ${TOKEN}`, [TOKEN])).toBe(true);
    expect(bearerTokenMatches(`Bearer ${'b'.repeat(48)}`, ['c'.repeat(48), 'b'.repeat(48)])).toBe(true);
    for (const header of [undefined, TOKEN, 'Bearer short', `Bearer ${'b'.repeat(48)}`, [`Bearer ${TOKEN}`]])
      expect(bearerTokenMatches(header, [TOKEN])).toBe(false);
  });

  it('reads only one well-formed token from the header', () => {
    for (const token of ['a'.repeat(32), 'a'.repeat(512), `${'!~'.repeat(20)}`])
      expect(bearerToken(`bearer ${token}`)).toBe(token);
    for (const token of ['a'.repeat(31), 'a'.repeat(513), `${TOKEN} ${TOKEN}`, `${TOKEN}é`, ` ${TOKEN}`, ''])
      expect(bearerToken(`Bearer ${token}`)).toBeUndefined();
    for (const header of [undefined, '', `Basic ${TOKEN}`, [`Bearer ${TOKEN}`]])
      expect(bearerToken(header)).toBeUndefined();
  });

  it('matches whole tokens, and none when no token is accepted', () => {
    const matches = tokenMatcher([TOKEN, 'b'.repeat(48)]);
    expect([TOKEN, 'b'.repeat(48), `${TOKEN}a`, TOKEN.slice(1), ''].map(matches)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(tokenMatcher([])(TOKEN)).toBe(false);
  });

  it('knows which hosts are only this machine', () => {
    for (const host of ['localhost', '127.0.0.1', '127.3.4.5', '::1', '[::1]']) expect(isLoopbackHost(host)).toBe(true);
    for (const host of ['0.0.0.0', '10.0.0.2', 'slicer', '::', '127.0.0.1.example', 'localhost.example'])
      expect(isLoopbackHost(host)).toBe(false);
  });

  it('normalises allowed hosts and refuses ports and URLs', () => {
    expect(normaliseAllowedHost(' Slicer. ')).toBe('slicer');
    expect(normaliseAllowedHost('fd00::1')).toBe('[fd00::1]');
    expect(normaliseAllowedHost('[FD00::1]')).toBe('[fd00::1]');
    expect(normaliseAllowedHost('192.168.0.4')).toBe('192.168.0.4');
    expect(normaliseAllowedHost('')).toBeNull();
    expect(normaliseAllowedHost('a..b')).toBeNull();
    expect(normaliseAllowedHost('slicer:8582')).toBeNull();
    expect(normaliseAllowedHost('https://slicer')).toBeNull();
  });
});

describe('derived TLS', () => {
  const brand = { salt: 'one', caName: 'CA', serverName: 'server' };

  it('is the same for the same token and differs per sidecar brand', () => {
    expect(deriveCaCertificate(brand, TOKEN)).toBe(deriveCaCertificate(brand, TOKEN));
    expect(deriveCaCertificate({ ...brand, salt: 'two' }, TOKEN)).not.toBe(deriveCaCertificate(brand, TOKEN));
    expect(deriveTlsIdentity(brand, TOKEN, ['slicer']).caCertificate).toBe(deriveCaCertificate(brand, TOKEN));
  });

  it.each([
    ['fd00::1', 'FD00:0:0:0:0:0:0:1'],
    ['[::1]', '0:0:0:0:0:0:0:1'],
    ['2001:db8::', '2001:DB8:0:0:0:0:0:0'],
    ['1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7:8'],
    ['fe80::1%eth0', 'FE80:0:0:0:0:0:0:1'],
    ['::ffff:192.0.2.1', '0:0:0:0:0:FFFF:C000:201'],
  ])('covers the IPv6 address %s', (host, expected) => {
    const { certificateChain } = deriveTlsIdentity(brand, TOKEN, [host]);
    expect(new X509Certificate(certificateChain).subjectAltName?.split(', ')).toContain(`IP Address:${expected}`);
  });

  it('covers names and IPv4 addresses once, and always this machine', () => {
    expect(derivedTlsHosts([' Slicer. ', 'slicer', '10.0.0.2', ''])).toEqual([
      '10.0.0.2',
      '127.0.0.1',
      'localhost',
      'slicer',
    ]);
    const { certificateChain, caCertificate } = deriveTlsIdentity(brand, TOKEN, ['Slicer', '10.0.0.2']);
    const certificate = new X509Certificate(certificateChain);
    expect(certificate.checkHost('slicer')).toBeDefined();
    expect(certificate.checkIP('10.0.0.2')).toBeDefined();
    expect(certificate.checkIP('127.0.0.1')).toBeDefined();
    expect(certificate.checkHost('other')).toBeUndefined();
    expect(certificate.verify(new X509Certificate(caCertificate).publicKey)).toBe(true);
  });

  it('needs a token', () => {
    expect(() => deriveCaCertificate(brand, '')).toThrow('token is required');
  });
});
