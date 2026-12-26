import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Runs against real files in a scratch config folder, which the module reads from XDG_CONFIG_HOME on load. */
describe('Linux autostart entries', () => {
  const originalPlatform = process.platform;
  const originalConfigHome = process.env.XDG_CONFIG_HOME;
  let root: string;
  let lock: typeof import('./linux-lock');
  let desktop: string;
  let service: string;
  let appImage: string;

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-autostart-'));
    process.env.XDG_CONFIG_HOME = path.join(root, 'config');
    desktop = path.join(root, 'config/autostart/attraccess-companion.desktop');
    service = path.join(root, 'config/systemd/user/attraccess-companion.service');
    appImage = file('My Apps/companion.AppImage');
    jest.isolateModules(() => {
      lock = require('./linux-lock');
    });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    process.env.XDG_CONFIG_HOME = originalConfigHome;
    if (originalConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
  });

  function file(name: string, content = ''): string {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    return target;
  }
  const read = (target: string) => fs.readFileSync(target, 'utf8');
  const exec = () => ({
    desktop: /^Exec=(.*)$/m.exec(read(desktop))?.[1],
    service: /^ExecStart=(.*)$/m.exec(read(service))?.[1],
  });
  /** A folder that counts as temporary; the scratch folder itself lies in the real one. */
  const tempDir = () => path.join(root, 'temp');
  const repair = (target = appImage) => lock.repairDesktopAutostart(target, [tempDir()]);
  const writeEntries = (target: string, extra = 'X-GNOME-Autostart-enabled=true') => {
    file('config/autostart/attraccess-companion.desktop', `[Desktop Entry]\nExec=${target}\n${extra}\n`);
    file('config/systemd/user/attraccess-companion.service', `[Service]\nExecStart=${target}\nRestart=on-failure\n`);
  };

  // The expected values were checked against systemd and GLib: both start the file they name.
  it.each([
    ['plain', '/opt/a b/app', '"/opt/a b/app"', ':"/opt/a b/app"'],
    ['dollar', '/opt/$HOME `x`/app', '"/opt/\\\\$HOME \\\\`x\\\\`/app"', ':"/opt/$HOME `x`/app"'],
    [
      'percent',
      '/opt/100%f/app',
      '/bin/sh -c "exec \\\\"\\\\$0\\\\" \\\\"\\\\$@\\\\"" "/opt/100%%f/app"',
      ':"/opt/100%%f/app"',
    ],
    [
      'quote and backslash',
      '/opt/a"b\\c/app',
      '"/opt/a\\\\"b\\\\\\\\c/app"',
      ':/bin/sh -c "exec \\"$0\\" \\"$@\\"" "/opt/a\\"b\\\\c/app"',
    ],
    ['apostrophe', "/opt/O'Neil/app", '"/opt/O\'Neil/app"', ':/bin/sh -c "exec \\"$0\\" \\"$@\\"" "/opt/O\'Neil/app"'],
  ])('quotes a path with %s characters for both formats', async (_case, target, inDesktop, inService) => {
    await lock.installDesktopAutostart(target);
    expect(exec()).toEqual({ desktop: inDesktop, service: inService });
  });

  it.each(['/opt/a b/app', '/opt/100% $x/app', '/opt/a"b\\c/app', "/opt/O'Neil/app"])(
    'reads %s back and leaves a working entry alone',
    async (name) => {
      const target = file(path.join('working', name));
      await lock.installDesktopAutostart(target);
      const before = [read(desktop), read(service)];
      await repair();
      expect([read(desktop), read(service)]).toEqual(before);
    },
  );

  it('replaces only the program of an entry whose file is gone', async () => {
    writeEntries('/nowhere/companion', 'Hidden=true\nX-GNOME-Autostart-enabled=false');
    await repair();
    expect(read(desktop)).toBe(`[Desktop Entry]\nExec="${appImage}"\nHidden=true\nX-GNOME-Autostart-enabled=false\n`);
    expect(read(service)).toBe(`[Service]\nExecStart=:"${appImage}"\nRestart=on-failure\n`);
  });

  it('replaces an entry that points into an AppImage mount, even while that mount exists', async () => {
    writeEntries(file('.mount_compaXY/attraccess-companion'));
    await repair();
    expect(exec()).toEqual({ desktop: `"${appImage}"`, service: `:"${appImage}"` });
  });

  // The mount folder is named after the first characters of the AppImage file, spaces and quotes included.
  it.each(['Lab "A', 'My Comp'])('replaces the whole of an unquoted mount path with `%s` in it', async (name) => {
    writeEntries(`/tmp/.mount_${name}AbCdEf/attraccess-companion --hidden`);
    await repair();
    expect(exec()).toEqual({ desktop: `"${appImage}" --hidden`, service: `:"${appImage}" --hidden` });
  });

  it('keeps arguments somebody added', async () => {
    writeEntries('/nowhere/companion --hidden');
    await repair();
    expect(exec()).toEqual({ desktop: `"${appImage}" --hidden`, service: `:"${appImage}" --hidden` });
  });

  it('passes added arguments on when the new path needs a shell', async () => {
    const target = file('100% "$&"/companion.AppImage');
    writeEntries('/nowhere/companion --hidden');
    await repair(target);
    for (const line of Object.values(exec()))
      expect(line).toMatch(/\$@.* "[^ ]*100%% .*companion\.AppImage" --hidden$/);
    // Both read back as the same file, so the next start leaves them alone.
    const before = [read(desktop), read(service)];
    await repair();
    expect([read(desktop), read(service)]).toEqual(before);
  });

  it('keeps an entry that is a link and leaves no other file behind', async () => {
    writeEntries('/nowhere/companion');
    const real = file('dotfiles/companion.desktop', read(desktop));
    fs.rmSync(desktop);
    fs.symlinkSync(real, desktop);
    await repair();
    expect(fs.readlinkSync(desktop)).toBe(real);
    expect(read(real)).toContain(appImage);
    expect(fs.readdirSync(path.dirname(real))).toEqual(['companion.desktop']);
    expect(fs.readdirSync(path.dirname(service))).toEqual(['attraccess-companion.service']);
  });

  it('leaves a command without a path alone', async () => {
    writeEntries('attraccess-companion --hidden');
    const before = [read(desktop), read(service)];
    await repair();
    expect([read(desktop), read(service)]).toEqual(before);
  });

  it('reports an entry it cannot read', async () => {
    fs.mkdirSync(desktop, { recursive: true });
    await expect(repair()).rejects.toThrow('EISDIR');
  });

  it('leaves an unquoted entry alone when the whole value is an existing file', async () => {
    writeEntries(file('old install/app'));
    const before = read(desktop);
    await repair();
    expect(read(desktop)).toBe(before);
  });

  it('does not recreate a deleted entry', async () => {
    writeEntries('/nowhere/companion');
    fs.rmSync(desktop);
    await repair();
    expect(fs.existsSync(desktop)).toBe(false);
    expect(read(service)).toContain(appImage);
  });

  it('never points an entry at a temporary or missing file', async () => {
    writeEntries('/nowhere/companion');
    const before = [read(desktop), read(service)];
    await repair(file('temp/attraccess-companion-update.AppImage'));
    await repair(file('.mount_compaZZ/attraccess-companion'));
    await repair(path.join(root, 'not-there.AppImage'));
    expect([read(desktop), read(service)]).toEqual(before);
  });
});
