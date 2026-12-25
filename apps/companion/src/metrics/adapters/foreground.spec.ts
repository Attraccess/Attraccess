import { EventEmitter } from 'events';
import { exec, execFile, spawn } from 'child_process';
import { PassThrough } from 'stream';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import { existsSync } from 'fs';
import { startUsbWatcher } from '../usb-watcher';
import { LinuxMetricsAdapter } from './linux';
import { MacosMetricsAdapter } from './macos';
import { WindowsMetricsAdapter } from './windows';
jest.mock('child_process', () => ({
  exec: Object.assign(jest.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: jest.fn() }),
  spawn: jest.fn(),
  execFile: jest.fn(),
}));
jest.mock('fs/promises', () => ({ readFile: jest.fn() }));
jest.mock('fs', () => ({ writeFileSync: jest.fn(), existsSync: jest.fn() }));
jest.mock('../usb-watcher', () => ({ startUsbWatcher: jest.fn() }));
const execute = promisify(exec) as jest.Mock;
const stopUsb = jest.fn();
/** What `xcode-select -p` answers: the developer folder, or an error. */
function developerTools(installed: boolean, answer = (reply: () => void) => reply()) {
  jest.mocked(existsSync).mockReturnValue(installed);
  jest.mocked(execFile).mockImplementation(((_file: string, _args: string[], done: unknown) => {
    const callback = done as (error: Error | null, stdout: string) => void;
    answer(() =>
      installed ? callback(null, '/Library/Developer/CommandLineTools\n') : callback(new Error('exit 2'), ''),
    );
  }) as unknown as typeof execFile);
}
function processFixture() {
  const child = Object.assign(new EventEmitter(), {
    stdout: Object.assign(new EventEmitter(), { setEncoding: jest.fn() }),
    kill: jest.fn(),
  });
  jest.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
  return child;
}
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(startUsbWatcher).mockReturnValue(stopUsb);
  developerTools(true);
});
afterEach(() => jest.useRealTimers());
it('buffers macOS foreground lines, deduplicates app changes, and releases native observers', async () => {
  const child = processFixture();
  const adapter = new MacosMetricsAdapter(),
    changed = jest.fn(),
    added = jest.fn();
  adapter.on('foregroundAppChanged', changed);
  adapter.on('usbDeviceAdded', added);
  await adapter.start();
  child.stdout.emit('data', '\n12|Editor|com.fixture.edi');
  expect(changed).not.toHaveBeenCalled();
  child.stdout.emit('data', 'tor\n12|Editor|com.fixture.editor\n13|Browser|com.fixture.browser\ninvalid\ninvalid\n');
  expect(changed.mock.calls.map(([app]) => app)).toEqual([
    { pid: 12, name: 'Editor', bundleId: 'com.fixture.editor' },
    { pid: 13, name: 'Browser', bundleId: 'com.fixture.browser' },
    null,
  ]);
  jest.mocked(startUsbWatcher).mock.calls[0][0]({ vendorId: 1, productId: 2 });
  expect(added).toHaveBeenCalledWith({ vendorId: 1, productId: 2 });
  adapter.stop();
  expect(child.kill).toHaveBeenCalledTimes(1);
  expect(stopUsb).toHaveBeenCalledTimes(1);
});
it('resolves Linux foreground changes, ignores unrelated xprop output and emits loss once', async () => {
  const child = processFixture();
  execute.mockResolvedValue({ stdout: '12' });
  jest.mocked(fs.readFile).mockResolvedValue('editor\n');
  const adapter = new LinuxMetricsAdapter(),
    changed = jest.fn();
  adapter.on('foregroundAppChanged', changed);
  await adapter.start();
  child.stdout.emit('data', '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x123\n');
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(changed).toHaveBeenCalledTimes(1);
  execute.mockResolvedValue({ stdout: '13' });
  jest.mocked(fs.readFile).mockResolvedValue('browser\n');
  child.stdout.emit('data', 'irrelevant\n_NET_ACTIVE_WINDOW(WINDOW): window id # 0x456\n');
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(changed).toHaveBeenLastCalledWith({ pid: 13, name: 'browser' });
  child.stdout.emit('data', '_NET_ACTIVE_WINDOW(WINDOW): 0x0\n_NET_ACTIVE_WINDOW(WINDOW): 0x0\n');
  expect(changed).toHaveBeenCalledTimes(3);
  expect(changed).toHaveBeenLastCalledWith(null);
  adapter.stop();
  expect(child.kill).toHaveBeenCalledTimes(1);
  expect(stopUsb).toHaveBeenCalledTimes(1);
});
it('does not start xprop after stop() was called while Linux still looks up the open program', async () => {
  processFixture();
  let answer: (result: { stdout: string }) => void = () => undefined;
  execute.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const adapter = new LinuxMetricsAdapter(),
    changed = jest.fn();
  adapter.on('foregroundAppChanged', changed);
  const starting = adapter.start();
  adapter.stop();
  await adapter.start(false);
  answer({ stdout: '' });
  await starting;
  expect(spawn).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});
it.each([
  ['macOS', MacosMetricsAdapter],
  ['Windows', WindowsMetricsAdapter],
])('reports the open program again after a restart on %s', async (_name, Adapter) => {
  const child = processFixture();
  const adapter = new Adapter(),
    changed = jest.fn();
  adapter.on('foregroundAppChanged', changed);
  await adapter.start();
  child.stdout.emit('data', '12|Editor\n');
  adapter.stop();
  child.stdout.removeAllListeners();
  await adapter.start();
  child.stdout.emit('data', '12|Editor\n');
  expect(changed).toHaveBeenCalledTimes(2);
});
it('does not start swift without the developer tools, and says so once', async () => {
  processFixture();
  developerTools(false);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const adapter = new MacosMetricsAdapter();
  await adapter.start();
  adapter.stop();
  await adapter.start();
  expect(spawn).not.toHaveBeenCalled();
  expect(execFile).toHaveBeenCalledWith('xcode-select', ['-p'], expect.any(Function));
  expect(warn).toHaveBeenCalledTimes(1);
  expect(startUsbWatcher).toHaveBeenCalledTimes(2);
});
it('starts swift with the developer tools, but not after stop() was called during the check', async () => {
  processFixture();
  await new MacosMetricsAdapter().start();
  expect(spawn).toHaveBeenCalledWith('swift', [expect.any(String)], expect.anything());

  jest.mocked(spawn).mockClear();
  let answer: () => void = () => undefined;
  developerTools(true, (reply) => (answer = reply));
  const adapter = new MacosMetricsAdapter();
  const starting = adapter.start();
  adapter.stop();
  answer();
  await starting;
  expect(spawn).not.toHaveBeenCalled();
});

describe('Windows foreground program', () => {
  const started = () => {
    const [file, args, options] = jest.mocked(spawn).mock.calls[0] as unknown as [
      string,
      string[],
      Record<string, unknown>,
    ];
    return { file, args, options, script: args[args.length - 1] };
  };

  it('starts one hidden PowerShell without a shell and hands it the whole script as one argument', async () => {
    jest.useFakeTimers();
    processFixture();
    const adapter = new WindowsMetricsAdapter();
    await adapter.start();
    await jest.advanceTimersByTimeAsync(5000);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(exec).not.toHaveBeenCalled();

    const { file, args, options, script } = started();
    expect(file).toBe('powershell.exe');
    expect(args.slice(0, -1)).toEqual(['-NoProfile', '-NonInteractive', '-Command']);
    expect(options).toMatchObject({ windowsHide: true });
    expect(options).not.toHaveProperty('shell');
    // The here-string needs its line breaks.
    expect(script).toMatch(/@'\r?\n[\s\S]*\r?\n'@/);
    // $PID is PowerShell's own process id and cannot be written.
    expect(script).not.toMatch(/\$pid\s*=(?!=)/i);
    expect(script).not.toMatch(/\[ref\]\s*\$pid\b/i);
    expect(script).toContain('UTF8Encoding');
    // It ends with the companion, and prints only changes, at once.
    expect(script).toContain(`$companion = Get-Process -Id ${process.pid} `);
    expect(script).toContain('while ($companion -and -not $companion.HasExited) {');
    expect(script).toMatch(
      /if \(\$line -cne \$last\) \{[^}]*WriteLine\(\$line\)[^}]*Flush\(\)[^}]*\$last = \$line[^}]*\}/,
    );
  });

  it('reports each change once, also split into pieces, and ends the process on stop()', async () => {
    const child = processFixture();
    const stdout = new PassThrough();
    Object.assign(child, { stdout });
    const adapter = new WindowsMetricsAdapter(),
      changed = jest.fn();
    adapter.on('foregroundAppChanged', changed);
    await adapter.start();
    const bytes = Buffer.from('12|Editör\r\n12|Editör\r\n13|browser\r\n\r\n');
    const insideUmlaut = bytes.indexOf(0xc3) + 1;
    stdout.write(bytes.subarray(0, insideUmlaut));
    stdout.write(bytes.subarray(insideUmlaut));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(changed.mock.calls.map(([app]) => app)).toEqual([
      { pid: 12, name: 'Editör' },
      { pid: 13, name: 'browser' },
      null,
    ]);
    adapter.stop();
    expect(child.kill).toHaveBeenCalledTimes(1);
    expect(stopUsb).toHaveBeenCalledTimes(1);
  });

  it('logs a PowerShell that cannot be started once and keeps running', async () => {
    const child = processFixture();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = new WindowsMetricsAdapter();
    await adapter.start();
    child.emit('error', new Error('ENOENT'));
    child.emit('exit', 1);
    adapter.stop();
    await adapter.start();
    child.emit('error', new Error('ENOENT'));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs a PowerShell that ends by itself, but not one that stop() ended', async () => {
    const child = processFixture();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = new WindowsMetricsAdapter();
    await adapter.start();
    adapter.stop();
    child.emit('exit', null);
    expect(warn).not.toHaveBeenCalled();
    await adapter.start();
    child.emit('exit', 1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ['Linux', LinuxMetricsAdapter],
  ['macOS', MacosMetricsAdapter],
  ['Windows', WindowsMetricsAdapter],
])('watches only USB on %s while the open program is not to be reported', async (_name, Adapter) => {
  const adapter = new Adapter();
  await adapter.start(false);
  expect(startUsbWatcher).toHaveBeenCalledTimes(1);
  expect(spawn).not.toHaveBeenCalled();
  expect(execFile).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
  adapter.stop();
  expect(stopUsb).toHaveBeenCalledTimes(1);
});
