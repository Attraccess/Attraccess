import { deriveSidecarCaCertificate } from '@attraccess/matter-contract/tls-identity';
import { selfSignedCertificate } from '../testing/certs';
import { readDeploymentConnection } from './deployment-config';

const TOKEN = 'deployment-token-0123456789abcdef0123456789';

/** A file reader over a fixed set of files; anything else does not exist. */
const files =
  (contents: Record<string, string>) =>
  (path: string): string => {
    if (path in contents) return contents[path];
    throw new Error('ENOENT');
  };
const none = files({});

describe('readDeploymentConnection', () => {
  it('provides nothing without the URL or without a token, so the stored settings apply as before', () => {
    expect(readDeploymentConnection({}, none)).toEqual({ provided: false });
    expect(readDeploymentConnection({ MATTER_SIDECAR_URL: 'https://host.docker.internal:8581' }, none)).toEqual({
      provided: false,
    });
    expect(readDeploymentConnection({ MATTER_SIDECAR_AUTH_TOKEN: TOKEN }, none)).toEqual({ provided: false });
    // Blank values, as `${MATTER_SIDECAR_AUTH_TOKEN:-}` renders an unset variable, count as unset.
    expect(
      readDeploymentConnection(
        { MATTER_SIDECAR_URL: 'https://host.docker.internal:8581', MATTER_SIDECAR_AUTH_TOKEN: ' ' },
        none,
      ),
    ).toEqual({ provided: false });
  });

  it('trusts the CA derived from the token for https without a CA file', () => {
    const result = readDeploymentConnection(
      { MATTER_SIDECAR_URL: 'https://host.docker.internal:8581/', MATTER_SIDECAR_AUTH_TOKEN: TOKEN },
      none,
    );
    expect(result).toEqual({
      provided: true,
      url: 'https://host.docker.internal:8581',
      trust: 'derived',
      caCertificate: null,
      client: {
        url: 'https://host.docker.internal:8581',
        token: TOKEN,
        caCertificate: deriveSidecarCaCertificate(TOKEN),
      },
      problem: null,
    });
  });

  it('reads the token from a file and lets a CA file win over the derived CA', async () => {
    const { cert } = await selfSignedCertificate();
    const result = readDeploymentConnection(
      {
        MATTER_SIDECAR_URL: 'https://matter.lan:8581',
        MATTER_SIDECAR_AUTH_TOKEN_FILE: '/run/secrets/token',
        MATTER_SIDECAR_CA_FILE: '/run/ca.pem',
      },
      files({ '/run/secrets/token': `${TOKEN}\n`, '/run/ca.pem': cert }),
    );
    expect(result).toMatchObject({
      provided: true,
      trust: 'ca_file',
      caCertificate: cert.trim(),
      client: { token: TOKEN, caCertificate: cert.trim() },
      problem: null,
    });
  });

  it('uses plain HTTP only to loopback, as `pnpm serve --with-matter` does', () => {
    expect(
      readDeploymentConnection({ MATTER_SIDECAR_URL: 'http://127.0.0.1:8583', MATTER_SIDECAR_AUTH_TOKEN: TOKEN }, none),
    ).toMatchObject({ trust: 'none', client: { url: 'http://127.0.0.1:8583', caCertificate: null }, problem: null });
  });

  it.each([
    [
      'plain http to another host',
      { MATTER_SIDECAR_URL: 'http://matter.lan:8581', MATTER_SIDECAR_AUTH_TOKEN: TOKEN },
      'MATTER_SIDECAR_URL: plain http is only allowed to a loopback address',
    ],
    [
      'an invalid URL',
      { MATTER_SIDECAR_URL: 'ftp://matter.lan', MATTER_SIDECAR_AUTH_TOKEN: TOKEN },
      'MATTER_SIDECAR_URL: must be an http or https URL',
    ],
    [
      'a short token',
      { MATTER_SIDECAR_URL: 'https://matter.lan', MATTER_SIDECAR_AUTH_TOKEN: 'short-secret' },
      'MATTER_SIDECAR_AUTH_TOKEN: the token must be 32-512 printable ASCII characters, without spaces.',
    ],
    [
      'both token variables',
      {
        MATTER_SIDECAR_URL: 'https://matter.lan',
        MATTER_SIDECAR_AUTH_TOKEN: TOKEN,
        MATTER_SIDECAR_AUTH_TOKEN_FILE: '/t',
      },
      'are both set',
    ],
    [
      'an unreadable token file',
      { MATTER_SIDECAR_URL: 'https://matter.lan', MATTER_SIDECAR_AUTH_TOKEN_FILE: '/missing' },
      'MATTER_SIDECAR_AUTH_TOKEN_FILE: the file cannot be read.',
    ],
    [
      'an unreadable CA file',
      {
        MATTER_SIDECAR_URL: 'https://matter.lan',
        MATTER_SIDECAR_AUTH_TOKEN: TOKEN,
        MATTER_SIDECAR_CA_FILE: '/missing',
      },
      'MATTER_SIDECAR_CA_FILE: the file cannot be read.',
    ],
  ] as Array<[string, Record<string, string>, string]>)(
    'still locks the settings but reports %s without a client or any value',
    (_name, env, message) => {
      const result = readDeploymentConnection(env, none);
      expect(result).toMatchObject({ provided: true, client: null, trust: null });
      expect((result as { problem: string }).problem).toContain(message);
      expect(JSON.stringify(result)).not.toContain('short-secret');
      expect(JSON.stringify(result)).not.toContain(TOKEN);
    },
  );

  it('refuses a CA file that is not a PEM bundle', () => {
    const result = readDeploymentConnection(
      { MATTER_SIDECAR_URL: 'https://matter.lan', MATTER_SIDECAR_AUTH_TOKEN: TOKEN, MATTER_SIDECAR_CA_FILE: '/ca' },
      files({ '/ca': 'not a certificate' }),
    );
    expect(result).toMatchObject({ provided: true, client: null, trust: null, caCertificate: null });
    expect((result as { problem: string }).problem).toContain('MATTER_SIDECAR_CA_FILE: the file must hold');
  });
});
