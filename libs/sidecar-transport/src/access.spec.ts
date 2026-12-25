import { bearerTokenMatches, isLoopbackHost, normaliseAllowedHost } from './access';
import { deriveCaCertificate, deriveTlsIdentity } from './derived-tls';

const TOKEN = 'a'.repeat(48);

describe('who may talk to a sidecar', () => {
  it('accepts only the bearer token of the list', () => {
    expect(bearerTokenMatches(`Bearer ${TOKEN}`, [TOKEN])).toBe(true);
    expect(bearerTokenMatches(`Bearer ${'b'.repeat(48)}`, ['c'.repeat(48), 'b'.repeat(48)])).toBe(true);
    for (const header of [undefined, TOKEN, 'Bearer short', `Bearer ${'b'.repeat(48)}`, [`Bearer ${TOKEN}`]])
      expect(bearerTokenMatches(header, [TOKEN])).toBe(false);
  });

  it('knows which hosts are only this machine', () => {
    for (const host of ['localhost', '127.0.0.1', '127.3.4.5', '::1', '[::1]']) expect(isLoopbackHost(host)).toBe(true);
    for (const host of ['0.0.0.0', '10.0.0.2', 'slicer']) expect(isLoopbackHost(host)).toBe(false);
  });

  it('normalises allowed hosts and refuses ports and URLs', () => {
    expect(normaliseAllowedHost(' Slicer. ')).toBe('slicer');
    expect(normaliseAllowedHost('fd00::1')).toBe('[fd00::1]');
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
});
