// jest.mock is hoisted before imports — keep it here.
/* eslint-disable import-x/first */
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
import { app } from 'electron';
import * as fs from 'fs';
import { installDesktopAutostart, repairDesktopAutostart } from './linux-lock';
/* eslint-enable import-x/first */

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.APPIMAGE;
});

describe('LinuxAdapter.applyUpdate', () => {
  it('uses process.env.APPIMAGE as the replace target when set', async () => {
    process.env.APPIMAGE = '/run/user/1000/app/Attraccess.AppImage';
    const allowQuit = jest.fn();
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit);

    expect(fs.copyFileSync).toHaveBeenCalledWith('/tmp/update.AppImage', '/run/user/1000/app/Attraccess.AppImage.tmp');
    expect(app.relaunch).toHaveBeenCalledWith({ execPath: '/run/user/1000/app/Attraccess.AppImage' });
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
    expect(app.relaunch).toHaveBeenCalledWith({ execPath: '/opt/attraccess/companion.AppImage' });
    expect(allowQuit).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
  });

  it('falls back to running from temp path when in-place replace fails', async () => {
    (fs.copyFileSync as jest.Mock).mockImplementation(() => {
      throw new Error('EACCES');
    });

    const allowQuit = jest.fn();
    await new LinuxAdapter().applyUpdate('/tmp/update.AppImage', '2.0.0', allowQuit);

    expect(app.relaunch).toHaveBeenCalledWith({ execPath: '/tmp/update.AppImage' });
    expect(allowQuit).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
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
