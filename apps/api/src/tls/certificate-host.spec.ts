import { X509Certificate } from 'crypto';
import { selfSignedCertificate } from '../test/self-signed-certificate.test-fixture';
import { certificateCoversHost, certificateHost } from './certificate-host';
import { generateCertificate } from './tls-files.test-fixture';

describe('certificateHost', () => {
  it.each([
    ['https://access.example', 'access.example'],
    ['https://Access.Example.:8443/path', 'access.example'],
    ['http://192.168.1.5:3000', '192.168.1.5'],
    ['https://[fd00::5]:3000', 'fd00::5'],
    ['not a url', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('reads the host of %p as %p', (url, host) => {
    expect(certificateHost(url)).toBe(host);
  });
});

// Generating real keys can take a while on a busy machine.
jest.setTimeout(60_000);

describe('certificateCoversHost', () => {
  it('compares names and addresses, IPv4 and IPv6', async () => {
    const { cert } = await generateCertificate(['access.example', '192.168.1.5', 'fd00::5']);
    const certificate = new X509Certificate(cert);
    const covered = (host: string) => certificateCoversHost(certificate, host);

    expect(['access.example', '192.168.1.5', 'fd00::5'].map(covered)).toEqual([true, true, true]);
    expect(['other.example', '192.168.1.6', 'fd00::6'].map(covered)).toEqual([false, false, false]);
  });

  it('ignores the common name, as browsers do', async () => {
    const { cert } = await selfSignedCertificate('access.example');
    expect(certificateCoversHost(new X509Certificate(cert), 'access.example')).toBe(false);
  });
});
