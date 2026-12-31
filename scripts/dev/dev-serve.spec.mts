import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { descendantPids, main, parseArgs, resolvePort } from './dev-serve.mts';

const state = vi.hoisted(() => ({
  spawn: vi.fn(),
  execFileSync: vi.fn(),
  spawnSync: vi.fn(),
  write: vi.fn(),
  remove: vi.fn(),
  free: vi.fn(),
  available: vi.fn(),
  plugins: vi.fn(),
  token: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  pick: vi.fn(),
  licenseOff: vi.fn(),
  applyLicense: vi.fn(),
}));
vi.mock('node:child_process', () => ({
  spawn: state.spawn,
  spawnSync: state.spawnSync,
  execFileSync: state.execFileSync,
}));
vi.mock('node:fs', () => ({
  writeFileSync: state.write,
  rmSync: state.remove,
  existsSync: () => false,
  readFileSync: vi.fn(),
}));
vi.mock('../lib/find-free-port.mts', () => ({ findFreePort: state.free, isPortFree: state.available }));
vi.mock('../lib/dev-serve-features.mts', async (original) => ({
  ...(await original<typeof import('../lib/dev-serve-features.mts')>()),
  discoverPlugins: state.plugins,
  ensureMatterToken: state.token,
  ensureSlicerToken: () => undefined,
  loadChoices: state.load,
  saveChoices: state.save,
  licenseServerOffByDefault: state.licenseOff,
}));
vi.mock('./dev-serve-picker.mts', () => ({ pickFeatures: state.pick }));
vi.mock('./dev-license.mts', async (original) => ({
  ...(await original<typeof import('./dev-license.mts')>()),
  applyDevelopmentLicense: state.applyLicense,
}));
const NONE = { kiosk: false, attractap: false, matter: false, slicer: false, wagoRuntime: false, plugins: [] };
let stdinIsTTY: boolean | undefined;
let child: EventEmitter & {
  killed: boolean;
  exitCode: number | null;
  signalCode: string | null;
  kill: ReturnType<typeof vi.fn>;
};
beforeEach(() => {
  vi.clearAllMocks();
  for (const name of ['PORT', 'VITE_PORT', 'VITE_PREVIEW_PORT', 'ATT_TEST_PORT', 'MATTER_SIDECAR_PORT'])
    vi.stubEnv(name, '');
  state.plugins.mockReturnValue(['matter', 'wago']);
  state.token.mockReturnValue('fixture-token');
  state.spawnSync.mockReturnValue({ status: 0 });
  state.load.mockReturnValue(undefined);
  state.licenseOff.mockReturnValue(true);
  stdinIsTTY = process.stdin.isTTY;
  process.stdin.isTTY = false;
  child = Object.assign(new EventEmitter(), { killed: false, exitCode: null, signalCode: null, kill: vi.fn() });
  state.spawn.mockReturnValue(child);
  state.free.mockImplementation(async (start: number) => start + 2);
  state.available.mockResolvedValue(true);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(process, 'on').mockReturnValue(process);
});
afterEach(() => {
  process.stdin.isTTY = stdinIsTTY as boolean;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('development server launcher', () => {
  it('parses targets, TUI, and passthrough arguments including a delimiter', () => {
    expect(parseArgs(['node', 'script'])).toEqual({
      only: 'both',
      tui: false,
      kiosk: false,
      attractap: false,
      matter: false,
      slicer: false,
      wagoRuntime: false,
      plugins: [],
      picker: true,
      passthroughArgs: [],
    });
    for (const only of ['api', 'frontend', 'both'])
      expect(parseArgs(['node', 'script', `--only=${only}`, '--tui', '--verbose', '--', '--only=unchanged'])).toEqual({
        only,
        tui: true,
        kiosk: false,
        attractap: false,
        matter: false,
        slicer: false,
        wagoRuntime: false,
        plugins: [],
        picker: true,
        passthroughArgs: ['--verbose', '--only=unchanged'],
      });
    expect(() => parseArgs(['node', 'script', '--only'])).toThrow('requires a value');
    expect(() => parseArgs(['node', 'script', '--only=other'])).toThrow('Invalid value');
  });
  it.each([
    [[], false, false],
    [['--with-kiosk'], true, false],
    [['--with-companion'], true, false],
    [['--with-attractap'], false, true],
    [['--with-kiosk', '--with-attractap'], true, true],
  ])('selects requested assets with %j', (flags, kiosk, attractap) => {
    expect(parseArgs(['node', 'script', ...flags])).toMatchObject({ kiosk, attractap });
  });
  it('rejects asset, plugin, Matter and license flags for a frontend-only launch', () => {
    for (const flag of [
      '--with-kiosk',
      '--with-attractap',
      '--with-matter',
      '--with-wago-runtime',
      '--with-plugin=wago',
      '--license=all',
      '--license=none',
    ])
      expect(() => parseArgs(['node', 'script', '--only=frontend', flag])).toThrow('require the API');
  });
  it('reads the license flags, and keeps the stored TEST key without --license', () => {
    expect(parseArgs(['node', 'script']).license).toBeUndefined();
    expect(
      parseArgs([
        'node',
        'script',
        '--license=wago,billing',
        '--license-users=2',
        '--license-resources=3',
        '--license-expires-in=2m',
        '--',
        '--license=passed-through',
      ]),
    ).toMatchObject({
      license: { preset: 'modules', modules: ['billing', 'wago'], users: 2, resources: 3, expiresInSeconds: 120 },
      passthroughArgs: ['--license=passed-through'],
    });
    expect(parseArgs(['node', 'script', '--only=api', '--license=none']).license).toEqual({
      preset: 'none',
      modules: [],
    });
  });
  it.each([
    [['--license'], 'needs a value'],
    [['--license-users=2'], 'needs --license'],
    [['--license=none', '--license-resources=2'], 'cannot apply'],
    [['--license=all', '--license-users=zero'], 'positive whole number'],
    [['--license=all', '--license-expires-in=soon'], 'positive duration'],
    [['--licence=all'], 'Unknown license flag: --licence=all'],
    [['--license=all', '--license-user=2'], 'Unknown license flag: --license-user=2'],
  ])('rejects the license flags %j', (flags, message) => {
    expect(() => parseArgs(['node', 'script', ...flags])).toThrow(message);
  });
  it('collects plugins from repeated and comma-separated flags and turns the picker off', () => {
    expect(
      parseArgs(['node', 'script', '--with-plugin=wago,shelly', '--with-plugins=wago', '--with-matter', '--no-picker']),
    ).toMatchObject({ matter: true, slicer: false, plugins: ['shelly', 'wago'], picker: false });
    expect(() => parseArgs(['node', 'script', '--with-plugin='])).toThrow('needs plugin names');
    expect(() => parseArgs(['node', 'script', '--with-plugin=a,,b'])).toThrow('needs plugin names');
  });
  it.each([
    [['--with-kiosk'], 'prepare-kiosk-assets'],
    [['--with-attractap'], 'prepare-attractap-assets'],
    [['--with-kiosk', '--with-attractap'], 'prepare-all-assets'],
  ])('finishes asset preparation before launching with %j', async (flags, targets) => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', ...flags]);
    const preparation = Object.assign(new EventEmitter(), {
      killed: false,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    });
    state.spawn.mockReturnValueOnce(preparation);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    expect(state.spawn.mock.calls[0][1]).toEqual([
      'nx',
      'run-many',
      '-t',
      targets,
      '--projects=api',
      '--outputStyle=stream',
    ]);
    preparation.emit('exit', 0, null);
    await startup;
    expect(state.spawn).toHaveBeenCalledTimes(2);
    expect(state.spawn.mock.calls[1][1]).toContain('serve');
  });
  it.each([
    ['exit', 1],
    ['exit', null, 'SIGTERM'],
    ['error', new Error('spawn failed')],
  ])('does not launch after asset preparation fails: %j', async (...failure) => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--with-attractap']);
    const startup = main();
    const rejected = expect(startup).rejects.toThrow(/Preparation failed|spawn failed/);
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    child.emit(failure[0] as string, ...failure.slice(1));
    await rejected;
    expect(state.spawn).toHaveBeenCalledTimes(1);
  });
  it('finds a free port unless an explicit valid port is requested', async () => {
    expect(await resolvePort('ATT_TEST_PORT', 5000, 'Test')).toBe(5002);
    vi.stubEnv('ATT_TEST_PORT', '5100');
    expect(await resolvePort('ATT_TEST_PORT', 5000, 'Test')).toBe(5100);
    expect(state.available).toHaveBeenCalledWith(5100);
    state.available.mockResolvedValue(false);
    await expect(resolvePort('ATT_TEST_PORT', 5000, 'Test')).rejects.toThrow('already in use');
    for (const value of ['0', '65536', '1.5', 'bad']) {
      vi.stubEnv('ATT_TEST_PORT', value);
      await expect(resolvePort('ATT_TEST_PORT', 5000, 'Test')).rejects.toThrow('not a valid port');
    }
  });
  it.each(['both', 'api', 'frontend'])('starts %s with isolated port metadata and environment', async (only) => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', `--only=${only}`, '--verbose']);
    await main();
    const [command, args, options] = state.spawn.mock.calls[0];
    expect(command).toBe('pnpm');
    expect(args).toEqual([
      'nx',
      'run-many',
      '-t',
      'serve',
      `--projects=${only === 'both' ? 'api,frontend' : only}`,
      '--outputStyle=stream',
      '--verbose',
    ]);
    const ports = JSON.parse(state.write.mock.calls[0][1]);
    if (only !== 'frontend') {
      expect(ports.api.port).toBe(3002);
      expect(options.env.PORT).toBe('3002');
    } else expect(ports.api).toBeUndefined();
    if (only !== 'api') {
      expect(ports.frontend.port).toBe(4202);
      expect(ports.preview.port).toBe(4302);
    } else expect(ports.frontend).toBeUndefined();
    if (only === 'both') expect(options.env.VITE_API_PROXY_TARGET).toBe('http://127.0.0.1:3002');
    expect(process.on).toHaveBeenCalledWith('exit', expect.any(Function));
    expect(process.on).toHaveBeenCalledWith('SIGINT', expect.any(Function));
  });
  it('lists every process below a parent from ps output', () => {
    const ps = ['  1     0', ' 10     1', ' 11    10', ' 12    11', ' 13    11', ' 20     1', 'junk'].join('\n');
    expect(descendantPids(10, ps)).toEqual([11, 12, 13]);
    expect(descendantPids(13, ps)).toEqual([]);
  });
  it.skipIf(process.platform === 'win32')(
    'signals the whole tree below the child, since the pnpm shim does not pass signals on',
    async () => {
      Object.assign(child, { pid: 10 });
      state.execFileSync.mockReturnValue(' 11    10\n 12    11\n 99     1\n');
      const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
      vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script']);
      await main();
      const onSigterm = vi.mocked(process.on).mock.calls.find(([event]) => event === 'SIGTERM')?.[1] as () => void;
      onSigterm();
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
      expect(kill.mock.calls).toEqual([
        [11, 'SIGTERM'],
        [12, 'SIGTERM'],
      ]);
      // A second signal means the first did not stop it: the tree is killed.
      onSigterm();
      expect(child.kill).toHaveBeenLastCalledWith('SIGKILL');
      expect(kill).toHaveBeenLastCalledWith(12, 'SIGKILL');
    },
  );
  it('exits on a signal when nothing is running', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script']);
    await main();
    child.exitCode = 0;
    const onSigint = vi.mocked(process.on).mock.calls.find(([event]) => event === 'SIGINT')?.[1] as () => void;
    onSigint();
    expect(exit).toHaveBeenCalledWith(130);
    expect(child.kill).not.toHaveBeenCalled();
  });
  it('builds plugins before choosing ports, so a parallel launch cannot take the same ones', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--with-plugin=wago']);
    const preparation = Object.assign(new EventEmitter(), {
      killed: false,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    });
    state.spawn.mockReturnValueOnce(preparation);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    expect(state.free).not.toHaveBeenCalled();
    expect(state.write).not.toHaveBeenCalled();
    preparation.emit('exit', 0, null);
    await startup;
    expect(state.free).toHaveBeenCalled();
  });
  it('leaves the token to the sidecar when a token file is configured', async () => {
    state.token.mockReturnValue(undefined);
    vi.stubEnv('MATTER_SIDECAR_AUTH_TOKEN', '');
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--only=api', '--with-matter']);
    const preparation = Object.assign(new EventEmitter(), {
      killed: false,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    });
    state.spawn.mockReturnValueOnce(preparation);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    preparation.emit('exit', 0, null);
    await startup;
    expect(state.spawn.mock.calls[1][2].env.MATTER_SIDECAR_AUTH_TOKEN).toBe('');
  });
  it('rejects plugins that do not exist before starting anything', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--with-plugin=nope']);
    await expect(main()).rejects.toThrow('Unknown plugin: nope. Available: matter, wago.');
    state.plugins.mockReturnValue([]);
    await expect(main()).rejects.toThrow('Available: none.');
    expect(state.spawn).not.toHaveBeenCalled();
  });
  it('installs plugins and runs the Matter sidecar with its own port and token', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--with-matter', '--with-plugin=wago']);
    const preparation = Object.assign(new EventEmitter(), {
      killed: false,
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    });
    state.spawn.mockReturnValueOnce(preparation);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    expect(state.spawn.mock.calls[0][1]).toEqual([
      'nx',
      'run-many',
      '-t',
      'install-dev',
      '--projects=plugin-matter,plugin-wago',
      '--outputStyle=stream',
    ]);
    preparation.emit('exit', 0, null);
    await startup;
    const [, args, options] = state.spawn.mock.calls[1];
    expect(args).toContain('--projects=api,frontend,matter-sidecar');
    expect(options.env.MATTER_SIDECAR_PORT).toBe('8583');
    expect(options.env.MATTER_SIDECAR_AUTH_TOKEN).toBe('fixture-token');
    // The plugin takes the connection from the API's environment, so nothing is entered by hand.
    expect(options.env.MATTER_SIDECAR_URL).toBe('http://127.0.0.1:8583');
    expect(JSON.parse(state.write.mock.calls[0][1]).matterSidecar).toEqual({
      port: 8583,
      url: 'http://127.0.0.1:8583',
    });
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('Matter   → http://127.0.0.1:8583');
  });
  it('rebuilds the WAGO runtime before installing its plugin with --with-wago-runtime', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--with-wago-runtime']);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    expect(state.spawn.mock.calls[0][1]).toEqual(
      expect.arrayContaining(['install-runtime-dev', '--projects=plugin-wago']),
    );
    child.emit('exit', 0, null);
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(2));
    expect(state.spawn.mock.calls[1][1]).toEqual(expect.arrayContaining(['install-dev', '--projects=plugin-wago']));
    child.emit('exit', 0, null);
    await startup;
    expect(state.spawn.mock.calls[2][1]).toContain('serve');
  });
  it('asks what to include with --tui on a terminal, offering the last pick, and remembers the answer', async () => {
    process.stdin.isTTY = true;
    const last = { ...NONE, plugins: ['wago'] };
    state.load.mockReturnValue(last);
    state.pick.mockResolvedValue({ ...NONE, attractap: true });
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--tui']);
    const startup = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    expect(state.pick).toHaveBeenCalledWith(['matter', 'wago'], last);
    expect(state.save).toHaveBeenCalledWith(expect.stringMatching(/\.dev-serve-choices\.json$/), {
      ...NONE,
      attractap: true,
    });
    expect(state.spawn.mock.calls[0][1]).toContain('prepare-attractap-assets');
    child.emit('exit', 0, null);
    await startup;
  });
  it('offers the flags instead of the last pick, and falls back to them without a saved pick', async () => {
    process.stdin.isTTY = true;
    state.pick.mockResolvedValue(NONE);
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--tui', '--with-kiosk']);
    await main();
    expect(state.pick).toHaveBeenLastCalledWith(['matter', 'wago'], { ...NONE, kiosk: true });
    expect(state.load).not.toHaveBeenCalled();
    vi.mocked(process.argv).splice(3, 1);
    await main();
    expect(state.pick).toHaveBeenLastCalledWith(['matter', 'wago'], NONE);
  });
  it('starts nothing when the picker is cancelled', async () => {
    process.stdin.isTTY = true;
    state.pick.mockResolvedValue(undefined);
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--tui']);
    await main();
    expect(console.log).toHaveBeenCalledWith('Cancelled.');
    expect(state.spawn).not.toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
  });
  it.each([[['--tui', '--no-picker']], [['--tui', '--only=frontend']], [[]]])('does not ask with %j', async (flags) => {
    process.stdin.isTTY = true;
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', ...flags]);
    await main();
    expect(state.pick).not.toHaveBeenCalled();
    expect(state.spawn).toHaveBeenCalledTimes(1);
  });
  it('does not ask without a terminal', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--tui']);
    await main();
    expect(state.pick).not.toHaveBeenCalled();
  });
  it('prepares the development database before starting the API, and not for the frontend alone', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--only=api']);
    await main();
    expect(state.spawnSync).toHaveBeenCalledWith(
      process.execPath,
      [expect.stringMatching(/scripts\/dev\/setup-dev-database\.mjs$/)],
      expect.objectContaining({ stdio: 'inherit' }),
    );
    state.spawnSync.mockClear();
    vi.mocked(process.argv).splice(2, 1, '--only=frontend');
    await main();
    expect(state.spawnSync).not.toHaveBeenCalled();
  });
  it('stores the TEST license after preparing the database, before plugins are installed and the API starts', async () => {
    const order: string[] = [];
    state.spawnSync.mockImplementation(() => (order.push('database'), { status: 0 }));
    state.applyLicense.mockImplementation(async () => void order.push('license'));
    state.spawn.mockImplementation(() => (order.push('spawn'), child));
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--only=api', '--license=all']);
    await main();
    expect(order).toEqual(['database', 'license', 'spawn']);
    expect(state.applyLicense).toHaveBeenCalledWith(
      { preset: 'all', modules: [] },
      expect.objectContaining({ workspaceRoot: process.cwd(), env: expect.any(Object) }),
    );
    state.applyLicense.mockClear();
    vi.mocked(process.argv).splice(3, 1);
    await main();
    expect(state.applyLicense).not.toHaveBeenCalled();
  });
  it('starts nothing when the TEST license cannot be stored', async () => {
    state.applyLicense.mockRejectedValue(new Error('Unknown license module: nope'));
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--license=nope']);
    await expect(main()).rejects.toThrow('Unknown license module: nope');
    expect(state.spawn).not.toHaveBeenCalled();
  });
  it('starts nothing when the development database cannot be prepared', async () => {
    state.spawnSync.mockReturnValue({ status: 1 });
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script']);
    await expect(main()).rejects.toThrow('Could not prepare the development database');
    expect(state.spawn).not.toHaveBeenCalled();
  });
  it('turns the license server off for the API unless it is configured', async () => {
    vi.stubEnv('LICENSE_SERVER_ENABLED', '');
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--only=api']);
    await main();
    expect(state.licenseOff).toHaveBeenCalledWith(expect.stringMatching(/\.env$/), expect.any(Object));
    expect(state.spawn.mock.calls[0][2].env.LICENSE_SERVER_ENABLED).toBe('false');
    state.licenseOff.mockReturnValue(false);
    await main();
    expect(state.spawn.mock.calls[1][2].env.LICENSE_SERVER_ENABLED).toBe('');
  });
  it('enables the terminal UI explicitly', async () => {
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--tui']);
    await main();
    expect(state.spawn.mock.calls[0][1]).toContain('--tui');
    expect(state.spawn.mock.calls[0][2].env.NX_TUI).toBe('true');
  });

  it('runs the slicer in a container on loopback and hands the API its address', async () => {
    vi.stubEnv('SLICER_SIDECAR_AUTH_TOKEN', 'x'.repeat(48));
    vi.stubEnv('SLICER_SIDECAR_PORT', '');
    vi.stubEnv('SLICER_ORCA_PATH', '');
    state.plugins.mockReturnValue(['printers']);
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'script', '--only=api', '--with-slicer']);
    child.exitCode = 0;
    const launched = main();
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(1));
    child.emit('exit', 0, null);
    await vi.waitFor(() => expect(state.spawn).toHaveBeenCalledTimes(2));
    await launched;
    const run = state.spawnSync.mock.calls.find((call) => call[1][0] === 'run');
    expect(run?.[1]).toContain('127.0.0.1:8584:8582');
    expect(state.spawn.mock.calls[1][2].env.SLICER_SIDECAR_URL).toBe('https://127.0.0.1:8584');
  });
});
