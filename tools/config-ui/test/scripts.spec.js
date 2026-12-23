const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
let directory;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'config-ui-scripts-'));
  fs.mkdirSync(path.join(directory, 'secrets', 'config-ui'), { recursive: true });
  fs.mkdirSync(path.join(directory, 'main-secret'));
});
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

describe('entrypoint.sh', () => {
  const settings = { ATTRACCESS_BASE_DOMAIN: 'lab.test', CONFIG_UI_PASSWORD: 'from-the-operator' };
  const inputsOf = (lines) => `${crypto.createHash('sha256').update(lines).digest('hex')}  -\n`;
  const currentInputs = inputsOf('ATTRACCESS_BASE_DOMAIN=lab.test\nCONFIG_UI_PASSWORD=from-the-operator\n');
  const secretFile = (name) => path.join(directory, 'secrets', 'config-ui', name);

  // The stand-in for node prints what the server would see.
  function run(env) {
    const bin = path.join(directory, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    const fakeNode = '#!/bin/sh\necho "started $1 password=$CONFIG_UI_PASSWORD tools=$TOOLS_PASSWORD"\n';
    fs.writeFileSync(path.join(bin, 'node'), fakeNode, { mode: 0o755 });
    const child = spawn('sh', [path.join(root, 'entrypoint.sh')], {
      env: { PATH: `${bin}:${process.env.PATH}`, UNRELATED: 'x', DNS_LOCAL_DOMAIN: '', ...settings, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    return { child, output: () => output, done: new Promise((resolve) => child.on('close', resolve)) };
  }

  it('starts at once with the container environment when there is no setup service', async () => {
    const { done, output } = run({ SERVICE_SECRETS_DIR: path.join(directory, 'missing') });
    expect(await done).toBe(0);
    expect(output()).toContain('started /app/server.js password=from-the-operator tools=');
    expect(output()).not.toContain('waiting');
  });

  it('waits until the settings belong to the current device variables', async () => {
    fs.writeFileSync(secretFile('env'), "export CONFIG_UI_PASSWORD='it'\\''s set up'\nexport TOOLS_PASSWORD='$HOME'\n");
    fs.writeFileSync(secretFile('inputs'), inputsOf('ATTRACCESS_BASE_DOMAIN=old.test\n'));
    const { done, output } = run({ SERVICE_SECRETS_DIR: path.join(directory, 'secrets') });
    while (!output()) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(output()).toBe('[config-ui] waiting for the setup service to provide the settings\n');
    fs.writeFileSync(secretFile('inputs'), currentInputs);
    expect(await done).toBe(0);
    expect(output()).toContain("password=it's set up tools=$HOME");
  });
});

describe('attraccess-passwords', () => {
  const script = path.join(root, 'bin', 'attraccess-passwords.js');
  const logins = [
    { name: 'Grafana', url: 'https://grafana.lab.test', user: 'admin', password: 'derived-1', source: 'derived' },
    {
      name: 'RabbitMQ',
      url: null,
      user: 'attraccess',
      password: 'chosen-2',
      source: 'variable',
      variable: 'RABBITMQ_DEFAULT_PASS',
      note: 'A note.',
    },
  ];

  const { exitCode } = process;
  const terminals = [process.stdin, process.stdout].map((stream) => [stream, stream.isTTY]);
  const savedEnv = { ...process.env };

  afterEach(() => {
    for (const [stream, isTTY] of terminals) stream.isTTY = isTTY;
    process.env = { ...savedEnv };
    process.exitCode = exitCode;
    jest.restoreAllMocks();
  });

  function run(terminal = true) {
    for (const [stream] of terminals) stream.isTTY = terminal;
    process.env.SERVICE_SECRETS_DIR = path.join(directory, 'secrets');
    process.env.MAIN_SECRET_DIR = path.join(directory, 'main-secret');
    const result = { stdout: '', stderr: '' };
    jest.spyOn(console, 'log').mockImplementation((text) => (result.stdout += text));
    jest.spyOn(console, 'error').mockImplementation((text) => (result.stderr += text));
    jest.isolateModules(() => require(script));
    result.status = process.exitCode;
    process.exitCode = exitCode;
    return result;
  }

  function provide(backupPassword) {
    const file = path.join(directory, 'secrets', 'config-ui', 'logins.json');
    fs.writeFileSync(file, JSON.stringify({ logins, backupPassword }));
    fs.writeFileSync(path.join(directory, 'main-secret', 'main-secret'), 'the-main-secret\nsecond line\n');
  }

  it('prints every login, the main secret and the backup password', () => {
    provide('backup-3');
    const { stdout, status } = run();
    expect(status).toBe(0);
    for (const text of [
      'https://grafana.lab.test',
      'derived-1',
      'chosen-2',
      'the-main-secret',
      'backup-3',
      'A note.',
    ]) {
      expect(stdout).toContain(text);
    }
    expect(stdout.match(/Set by the device variable/g)).toHaveLength(1);
    expect(stdout).toContain('Set by the device variable RABBITMQ_DEFAULT_PASS');
    expect(stdout).not.toContain('second line');
    expect(stdout).toContain('password manager');
  });

  it('says when backups have not been set up', () => {
    provide(null);
    expect(run().stdout).toContain('backups have not been set up');
  });

  it('prints nothing secret outside a terminal and explains missing files', () => {
    expect(run()).toMatchObject({ status: 1, stderr: expect.stringContaining('setup service') });
    provide('backup-3');
    const { stdout, status } = run(false);
    expect(status).toBe(1);
    expect(stdout).toBe('');
  });
});
