import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { runProcess } from './process';
import {
  kexinitHostKeyAlgorithms,
  pinnedHostKey,
  probeSshServer,
  scanHostKey,
  WagoHostKeyScanError,
} from './host-identity';
import { WagoSshError } from './ssh-errors';

jest.mock('./process', () => ({ runProcess: jest.fn() }));

const host = '192.168.8.190';
const sshString = (value: Buffer | string) => {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};
const mpint = (value: Buffer) => sshString(value[0] & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
const b64 = (value: string) => Buffer.from(value, 'base64url');

function ed25519Line() {
  const jwk = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' });
  return `${host} ssh-ed25519 ${Buffer.concat([sshString('ssh-ed25519'), sshString(b64(jwk.x as string))]).toString('base64')}`;
}
function ecdsaLine() {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-521' }).publicKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), b64(jwk.x as string), b64(jwk.y as string)]);
  const blob = Buffer.concat([sshString('ecdsa-sha2-nistp521'), sshString('nistp521'), sshString(point)]);
  return `${host} ecdsa-sha2-nistp521 ${blob.toString('base64')}`;
}
function rsaLine(bits: number) {
  const jwk = generateKeyPairSync('rsa', { modulusLength: bits }).publicKey.export({ format: 'jwk' });
  const blob = Buffer.concat([sshString('ssh-rsa'), mpint(b64(jwk.e as string)), mpint(b64(jwk.n as string))]);
  return `${host} ssh-rsa ${blob.toString('base64')}`;
}
// WAGO's public placeholder keys (WAGO/cc100-firmware-sdk ptxproj/projectroot/etc/dropbear), public halves only.
const placeholder = {
  ed25519: `${host} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAgkDen7MoWHDyyoWQXHPJjvkhMeDOoJN/gDqlXhmLx`,
  ecdsa: `${host} ecdsa-sha2-nistp521 AAAAE2VjZHNhLXNoYTItbmlzdHA1MjEAAAAIbmlzdHA1MjEAAACFBAGG8HY9HBjf1pvb/Pe5IgO7pHlTxtXF4V8bwsjpOR7FKdZ1f8bf10CSJ3UQT66vKuq1lkffItCECef+ZnrqZFa8aQDlxYWPROwwE1P2DjCfAvwkwKiEII8h5h/+BPdr5PvU583rhMLi3ICaMe/x1sbEBuwuk/QOVc+wcURVFrW0qfflgA==`,
};

/** `ssh-keygen -lf` as OpenSSH prints it: bits, SHA-256 of the key blob, comment, type. */
function keygenLine(line: string) {
  const [comment, type, key] = line.split(' ');
  const blob = Buffer.from(key, 'base64');
  const fingerprint = `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`;
  let bits = 256;
  if (type.startsWith('ecdsa')) bits = Number(type.slice(-3));
  if (type === 'ssh-rsa') {
    const nOffset = 15 + blob.readUInt32BE(11);
    let n = blob.subarray(nOffset + 4, nOffset + 4 + blob.readUInt32BE(nOffset));
    if (n[0] === 0) n = n.subarray(1);
    bits = (n.length - 1) * 8 + 32 - Math.clz32(n[0]);
  }
  const label = { 'ssh-ed25519': 'ED25519', 'ssh-rsa': 'RSA' }[type] ?? 'ECDSA';
  return { text: `${bits} ${fingerprint} ${comment} (${label})`, fingerprint };
}
const fingerprintOf = (line: string) => keygenLine(line).fingerprint;

let keyscan: string;
const scanTypes: Record<string, (type: string) => boolean> = {
  ed25519: (type) => type === 'ssh-ed25519',
  ecdsa: (type) => type.startsWith('ecdsa-sha2-'),
  rsa: (type) => type === 'ssh-rsa',
};
/** ssh-keyscan as it behaves: only the requested key types, and exit 1 (a rejection) when it got none. */
function keyscanFor(types: string) {
  const wanted = types.split(',').map((type) => scanTypes[type]);
  const lines = keyscan.split('\n').filter((line) => {
    const type = line.split(' ')[1] ?? '';
    return !Object.values(scanTypes).some((known) => known(type)) || wanted.some((match) => match(type));
  });
  if (!lines.some((line) => Object.values(scanTypes).some((known) => known(line.split(' ')[1] ?? ''))))
    throw new Error('Commissioning subprocess failed.');
  return lines.join('\n');
}
const keyscanCalls = () => jest.mocked(runProcess).mock.calls.filter(([command]) => command === 'ssh-keyscan');
beforeEach(() => {
  keyscan = '';
  jest.mocked(runProcess).mockReset();
  jest.mocked(runProcess).mockImplementation(async (command, args) => {
    if (command === 'ssh-keyscan') {
      expect(args).toEqual([
        '-T',
        '15',
        '-t',
        expect.stringMatching(/^(?:ed25519|ecdsa|rsa)(?:,(?:ecdsa|rsa))*$/),
        host,
      ]);
      return keyscanFor(args[3]);
    }
    if (command === 'ssh-keygen') {
      const lines = readFileSync(args[1], 'utf8').split('\n').filter(Boolean);
      return lines.map((line) => `${keygenLine(line).text}\n`).join('');
    }
    throw new Error(`unexpected ${command}`);
  });
});
const offering = (offered: string[] | null) => async () => ({ offered });

describe('controller host-key scan', () => {
  it('prefers Ed25519 when the controller offers every type (FW31, dropbear 2025.88)', async () => {
    const ed = ed25519Line();
    keyscan = [rsaLine(2048), ecdsaLine(), ed].join('\n') + '\n';
    await expect(scanHostKey(host, offering(['ssh-ed25519', 'ecdsa-sha2-nistp521', 'rsa-sha2-256']))).resolves.toEqual({
      fingerprint: fingerprintOf(ed),
      family: 'ed25519',
      label: 'Ed25519',
    });
  });

  it('pins ECDSA on a FW28-like controller offering only ssh-rsa and ecdsa-sha2-nistp521 (dropbear 2022.83)', async () => {
    const ecdsa = ecdsaLine();
    keyscan = `# ${host}:22 SSH-2.0-dropbear_2022.83\n${rsaLine(2048)}\n${ecdsa}\n`;
    await expect(scanHostKey(host, offering(['ssh-rsa', 'ecdsa-sha2-nistp521']))).resolves.toEqual({
      fingerprint: fingerprintOf(ecdsa),
      family: 'ecdsa',
      label: 'ECDSA',
    });
  });

  it('pins RSA of at least 2048 bits when nothing better is offered', async () => {
    const rsa = rsaLine(2048);
    keyscan = `${rsa}\n`;
    await expect(scanHostKey(host, offering(['ssh-rsa']))).resolves.toMatchObject({
      fingerprint: fingerprintOf(rsa),
      label: 'RSA',
    });
  });

  it('refuses RSA below 2048 bits, naming what was offered', async () => {
    keyscan = `${rsaLine(1024)}\n`;
    const scan = scanHostKey(host, offering(['ssh-rsa', 'rsa-sha2-256']));
    await expect(scan).rejects.toBeInstanceOf(WagoHostKeyScanError);
    await expect(scan).rejects.toThrow(
      'The controller offers no SSH host key Attraccess accepts (offered: RSA-1024). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
    );
  });

  it('refuses a DSS-only controller', async () => {
    await expect(scanHostKey(host, offering(['ssh-dss']))).rejects.toThrow(
      'The controller offers no SSH host key Attraccess accepts (offered: DSS). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.',
    );
  });

  it('marks a controller that serves only WAGO placeholder keys, so commissioning replaces them', async () => {
    keyscan = `${placeholder.ed25519}\n${placeholder.ecdsa}\n`;
    await expect(scanHostKey(host, offering(null))).resolves.toEqual({
      fingerprint: 'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM',
      family: 'ed25519',
      label: 'Ed25519',
      placeholder: true,
    });
  });

  it.each(Object.entries(placeholder))(
    'never pins the WAGO placeholder %s key, but pins a genuine key served next to it',
    async (_, line) => {
      const genuine = ecdsaLine();
      keyscan = `${line}\n${genuine}\n`;
      await expect(scanHostKey(host, offering(null))).resolves.toMatchObject({
        fingerprint: fingerprintOf(genuine),
        family: 'ecdsa',
      });
    },
  );

  it('reports missing OpenSSH client tools as an administrator problem', async () => {
    jest.mocked(runProcess).mockRejectedValue(new WagoSshError('tools-missing'));
    await expect(scanHostKey(host, offering(null))).rejects.toThrow(
      'The Attraccess server is missing the OpenSSH client tools (ssh-keyscan / ssh-keygen). Install OpenSSH on the server.',
    );
  });

  it('never puts keyscan output into its messages', async () => {
    keyscan = `${host} ssh-dss AAAAsecret-output\nprivate-noise\n`;
    const error = await scanHostKey(host, offering(['ssh-dss'])).catch((caught: Error) => caught);
    expect(String(error)).not.toMatch(/secret-output|private-noise|AAAA/);
  });
});

describe('pinned host key for later connections', () => {
  it.each([
    ['Ed25519 (existing pins keep working)', ed25519Line, 'ssh-ed25519'],
    ['ECDSA', ecdsaLine, 'ecdsa-sha2-nistp521'],
    ['RSA', () => rsaLine(2048), 'rsa-sha2-512,rsa-sha2-256'],
  ])('writes only the pinned %s key and admits only its algorithm', async (_, make, algorithms) => {
    const pinned = make();
    keyscan = [ed25519Line(), ecdsaLine(), rsaLine(2048), pinned].join('\n') + '\n';
    await expect(pinnedHostKey(host, fingerprintOf(pinned))).resolves.toEqual({
      knownHosts: `${pinned}\n`,
      algorithms,
    });
  });

  it('refuses a controller whose pinned key is gone', async () => {
    keyscan = `${ecdsaLine()}\n`;
    const error = await pinnedHostKey(host, 'SHA256:not-the-pinned-key').catch((caught: Error) => caught);
    // A WagoSshError, so delivery shows this text instead of "identity could not be read".
    expect(error).toBeInstanceOf(WagoSshError);
    expect(error).toMatchObject({
      failure: 'host-key-changed',
      message:
        "The controller's SSH host key changed since it was scanned; do not continue until you have checked why.",
    });
  });

  it.each([
    [
      'unreachable',
      new WagoHostKeyScanError('did not answer', 'unreachable'),
      'The controller did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address, then try again.',
    ],
    [
      'refused',
      new WagoHostKeyScanError('refused', 'refused'),
      'The controller refused the SSH connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
    ],
    [
      'connection-lost',
      null,
      'The SSH connection to the controller was lost during the operation. Check its power and network, then retry.',
    ],
  ])('reports a controller that serves no key as %s, not as a changed key', async (failure, probeError, message) => {
    // ssh-keyscan exits 1 when it gets no key.
    jest.mocked(runProcess).mockRejectedValueOnce(new Error('Commissioning subprocess failed.'));
    const probe = probeError ? () => Promise.reject(probeError) : offering(['ssh-ed25519']);
    const error = await pinnedHostKey(host, 'SHA256:pinned', probe).catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(WagoSshError);
    expect(error).toMatchObject({ failure, message });
  });

  it('keeps the missing OpenSSH client its own failure', async () => {
    jest.mocked(runProcess).mockRejectedValueOnce(new WagoSshError('tools-missing'));
    await expect(pinnedHostKey(host, 'SHA256:pinned', offering(['ssh-ed25519']))).rejects.toMatchObject({
      failure: 'tools-missing',
    });
  });

  it('costs one key scan for an Ed25519 pin', async () => {
    const pinned = ed25519Line();
    keyscan = [pinned, ecdsaLine(), rsaLine(2048)].join('\n') + '\n';
    await pinnedHostKey(host, fingerprintOf(pinned));
    expect(keyscanCalls().map(([, args]) => args[3])).toEqual(['ed25519']);
  });

  it('does not report a changed key when one scan round lost its connection', async () => {
    const pinned = ecdsaLine();
    keyscan = [ed25519Line(), pinned].join('\n') + '\n';
    const real = jest.mocked(runProcess).getMockImplementation()!;
    let dropped = false;
    jest.mocked(runProcess).mockImplementation(async (command, args, ...rest) => {
      if (command === 'ssh-keyscan' && args[3] === 'ecdsa,rsa' && !dropped) {
        dropped = true;
        throw new Error('Commissioning subprocess failed.');
      }
      return real(command, args, ...rest);
    });
    await expect(pinnedHostKey(host, fingerprintOf(pinned))).resolves.toMatchObject({
      algorithms: 'ecdsa-sha2-nistp521',
    });
    expect(keyscanCalls().map(([, args]) => args[3])).toEqual(['ed25519', 'ecdsa,rsa', 'ed25519,ecdsa,rsa']);
  });

  it('never pins the SHA-1 ssh-rsa signature algorithm', async () => {
    const rsa = rsaLine(2048);
    keyscan = `${rsa}\n`;
    expect((await pinnedHostKey(host, fingerprintOf(rsa))).algorithms.split(',')).not.toContain('ssh-rsa');
  });
});

describe('port 22 probe', () => {
  const servers: Server[] = [];
  const sockets: Socket[] = [];
  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.destroy());
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });
  const listen = (onConnection: (socket: Socket) => void) =>
    new Promise<number>((resolve) => {
      const server = createServer((socket) => {
        sockets.push(socket);
        onConnection(socket);
      });
      servers.push(server);
      server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port));
    });
  const kexinit = (hostKeys: string) => {
    const payload = Buffer.concat([
      Buffer.from([20]),
      Buffer.alloc(16),
      sshString('curve25519-sha256'),
      sshString(hostKeys),
      ...Array.from({ length: 8 }, () => sshString('none')),
      Buffer.from([0]),
      Buffer.alloc(4),
    ]);
    const padding = 8 - ((payload.length + 5) % 8) + 8;
    const length = Buffer.alloc(4);
    length.writeUInt32BE(payload.length + padding + 1);
    return Buffer.concat([length, Buffer.from([padding]), payload, Buffer.alloc(padding)]);
  };

  it('reads the host-key algorithms an SSH server offers', async () => {
    const port = await listen((socket) => {
      socket.write('SSH-2.0-dropbear_2022.83\r\n');
      socket.write(kexinit('ssh-rsa,ecdsa-sha2-nistp521'));
    });
    await expect(probeSshServer('127.0.0.1', port)).resolves.toEqual({ offered: ['ssh-rsa', 'ecdsa-sha2-nistp521'] });
  });

  it('tells "refused" apart (SSH disabled)', async () => {
    const port = await listen(() => undefined);
    await new Promise((resolve) => servers.pop()?.close(resolve));
    await expect(probeSshServer('127.0.0.1', port)).rejects.toThrow(
      'The controller at 127.0.0.1 refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
    );
  });

  it('tells "not SSH" apart when something else answers', async () => {
    const port = await listen((socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'));
    await expect(probeSshServer('127.0.0.1', port)).rejects.toThrow(
      "Something answered on port 22 at 127.0.0.1, but it is not an SSH server. Check the controller's IP address.",
    );
  });

  it('tells "not SSH" apart when a server stays silent', async () => {
    const port = await listen(() => undefined);
    await expect(probeSshServer('127.0.0.1', port, 200)).rejects.toThrow('but it is not an SSH server');
  });

  it('tells "unreachable" apart when nothing answers', async () => {
    await expect(probeSshServer('10.255.255.1', 22, 200)).rejects.toThrow(
      'The controller at 10.255.255.1 did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address.',
    );
  });

  it('bounds KEXINIT parsing', () => {
    expect(kexinitHostKeyAlgorithms(Buffer.alloc(3))).toBeUndefined();
    expect(kexinitHostKeyAlgorithms(Buffer.from([0xff, 0xff, 0xff, 0xff, 0]))).toBeNull();
    expect(kexinitHostKeyAlgorithms(kexinit('ssh-ed25519\n'))).toBeNull();
    expect(kexinitHostKeyAlgorithms(kexinit('ssh-ed25519'))).toEqual(['ssh-ed25519']);
  });
});
