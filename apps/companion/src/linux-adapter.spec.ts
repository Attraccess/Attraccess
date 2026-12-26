// jest.mock is hoisted before imports — keep it here.
/* eslint-disable import-x/first */
jest.mock('child_process', () => ({ spawn: jest.fn() }));

jest.mock('electron', () => ({
  app: {
    relaunch: jest.fn(),
    quit: jest.fn(),
    getPath: jest.fn((name: string) => (name === 'temp' ? '/var/temp' : '/opt/attraccess/companion.AppImage')),
  },
}));

jest.mock('fs', () => ({
  copyFileSync: jest.fn(),
  chmodSync: jest.fn(),
  renameSync: jest.fn(),
  unlinkSync: jest.fn(),
}));

jest.mock('./linux-lock', () => ({
  tryLockSession: jest.fn(),
  installDesktopAutostart: jest.fn(),
  repairDesktopAutostart: jest.fn(),
  tryVtLock: jest.fn(),
  releaseVtLock: jest.fn(),
}));

import { LinuxAdapter } from './linux-adapter';
import { spawn } from 'child_process';
import { app } from 'electron';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import { installDesktopAutostart, repairDesktopAutostart } from './linux-lock';
/* eslint-enable import-x/first */

/** The program the waiting shell starts, followed by its arguments. */
function started(): string[] {
  expect(spawn).toHaveBeenCalledTimes(1);
  const [shell, args, options] = (spawn as jest.Mock).mock.calls[0];
  expect(shell).toBe('/bin/sh');
  expect(args[2]).toBe(String(process.pid));
  expect(options).toEqual({ detached: true, stdio: 'ignore' });
  return args.slice(3);
}

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.APPIMAGE;
  (spawn as jest.Mock).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { unref: jest.fn() });
    process.nextTick(() => child.emit('spawn'));
    return child;
  });
});

describe('LinuxAdapter.applyUpdate', () => {
  it('uses process.env.APPIMAGE as the replace target when set', async () => {
    process.env.APPIMAGE = '/run/user/1000/app/Attraccess.AppImage';
    const allowQuit = jest.fn();
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit);

    expect(fs.copyFileSync).toHaveBeenCalledWith('/tmp/update.AppImage', '/run/user/1000/app/Attraccess.AppImage.tmp');
    expect(started()).toEqual(['/run/user/1000/app/Attraccess.AppImage', ...process.argv.slice(1)]);
    expect(allowQuit).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
  });

  it('falls back to app.getPath("exe") when APPIMAGE env var is not set', async () => {
    const allowQuit = jest.fn();
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit);

    expect(fs.copyFileSync).toHaveBeenCalledWith('/tmp/update.AppImage', '/opt/attraccess/companion.AppImage.tmp');
    expect(fs.chmodSync).toHaveBeenCalledWith('/opt/attraccess/companion.AppImage.tmp', 0o755);
    expect(fs.renameSync).toHaveBeenCalledWith(
      '/opt/attraccess/companion.AppImage.tmp',
      '/opt/attraccess/companion.AppImage',
    );
    expect(started()).toEqual(['/opt/attraccess/companion.AppImage', ...process.argv.slice(1)]);
    expect(allowQuit).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
  });

  it('falls back to running from temp path when in-place replace fails', async () => {
    (fs.copyFileSync as jest.Mock).mockImplementation(() => {
      throw new Error('EACCES');
    });

    const allowQuit = jest.fn();
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit);

    expect(started()).toEqual(['/tmp/update.AppImage', ...process.argv.slice(1)]);
    expect(allowQuit).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
  });

  it('starts the new app once, with its arguments, after this process has exited', async () => {
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', jest.fn());
    const [shell, [flag, script]] = (spawn as jest.Mock).mock.calls[0];
    const real = jest.requireActual<typeof import('child_process')>('child_process');
    // Fd 3 stands for the pipe of the old AppImage: the new app must not inherit it.
    const app = 'echo "started: $1"; if [ -e /dev/fd/3 ]; then echo "fd 3 is open"; fi';
    const old = real.spawn('/bin/sh', ['-c', 'read -r _'], { stdio: ['pipe', 'ignore', 'ignore'] });
    const waiting = real.spawn(shell, [flag, script, String(old.pid), '/bin/sh', '-c', app, 'app', 'an argument'], {
      stdio: ['ignore', 'pipe', 'inherit', 'pipe'],
    });
    let output = '';
    waiting.stdout?.on('data', (data) => (output += data));
    const closed = new Promise((resolve) => waiting.on('close', resolve));
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(output).toBe('');
    } finally {
      old.stdin?.end();
      await closed;
    }
    expect(output).toBe('started: an argument\n');
  });

  it('restarts without app.relaunch, whose child could not mount an AppImage', async () => {
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', jest.fn());

    expect(app.relaunch).not.toHaveBeenCalled();
  });

  it('keeps the app running when the restart cannot be started', async () => {
    (spawn as jest.Mock).mockImplementation(() => {
      const child = Object.assign(new EventEmitter(), { unref: jest.fn() });
      process.nextTick(() => child.emit('error', new Error('spawn /bin/sh ENOENT')));
      return child;
    });
    const allowQuit = jest.fn();

    await expect(new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit)).rejects.toThrow('ENOENT');
    expect(allowQuit).not.toHaveBeenCalled();
    expect(app.quit).not.toHaveBeenCalled();
  });
});

describe('LinuxAdapter autostart target', () => {
  it('is the AppImage file, not the binary inside its mount', async () => {
    process.env.APPIMAGE = '/home/me/Apps/Attraccess.AppImage';
    await new LinuxAdapter().installStartupEntry(app);
    expect(installDesktopAutostart).toHaveBeenCalledWith('/home/me/Apps/Attraccess.AppImage');
  });

  it('is the same for a repair, which must not use the temporary folders', async () => {
    process.env.APPIMAGE = '/home/me/Apps/Attraccess.AppImage';
    await new LinuxAdapter().repairStartupEntry(app);
    expect(repairDesktopAutostart).toHaveBeenCalledWith('/home/me/Apps/Attraccess.AppImage', ['/var/temp', '/tmp']);
  });
});
