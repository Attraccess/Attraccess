// jest.mock is hoisted before imports — keep it here.
/* eslint-disable import/first */
jest.mock('electron', () => ({
  app: { relaunch: jest.fn(), quit: jest.fn() },
  dialog: { showMessageBox: jest.fn().mockResolvedValue({ response: 0 }) },
  shell: { showItemInFolder: jest.fn() },
}));

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
}));

jest.mock('fs', () => ({
  mkdirSync: jest.fn(),
  readdirSync: jest.fn(),
  existsSync: jest.fn(),
  rmSync: jest.fn(),
  renameSync: jest.fn(),
  unlinkSync: jest.fn(),
}));

jest.mock('./macos-lock', () => ({
  hasAccessibilityPermission: jest.fn().mockReturnValue(true),
  promptAccessibilityPermission: jest.fn(),
  installLaunchAgent: jest.fn(),
}));

import { MacosAdapter } from './macos-adapter';
import { app, dialog, shell } from 'electron';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
/* eslint-enable import/first */

beforeEach(() => {
  jest.clearAllMocks();
  (fs.readdirSync as jest.Mock).mockReturnValue(['Attraccess Companion.app']);
  (fs.existsSync as jest.Mock).mockReturnValue(true);
  (fs.renameSync as jest.Mock).mockReset();
  (fs.rmSync as jest.Mock).mockReset();
});

describe('MacosAdapter.applyUpdate', () => {
  it('updates from a ZIP', () => {
    expect(new MacosAdapter().updateExtension).toBe('.zip');
  });

  it('unpacks the ZIP with ditto -x -k, swaps the bundle and relaunches', async () => {
    const allowQuit = jest.fn();
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', allowQuit);

    const calls = (execFileSync as jest.Mock).mock.calls;
    expect(calls[0][0]).toBe('ditto');
    expect(calls[0][1].slice(0, 2)).toEqual(['-x', '-k']);
    expect(calls[0][1][2]).toBe('/tmp/update.zip');
    expect(calls.every(([cmd]) => cmd === 'ditto')).toBe(true);
    expect(fs.renameSync).toHaveBeenCalledTimes(2);
    expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/update.zip');
    expect(allowQuit).toHaveBeenCalled();
    expect(app.relaunch).toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('still relaunches when post-swap cleanup throws', async () => {
    (fs.rmSync as jest.Mock).mockImplementation((target: string) => {
      if (target.endsWith('.old') && (fs.renameSync as jest.Mock).mock.calls.length === 2) throw new Error('busy');
    });

    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect(app.relaunch).toHaveBeenCalled();
    expect(shell.showItemInFolder).not.toHaveBeenCalled();
  });

  it('rolls back the old bundle and shows the manual dialog when the swap fails', async () => {
    (fs.renameSync as jest.Mock)
      .mockImplementationOnce(() => undefined) // current -> .old
      .mockImplementationOnce(() => {
        throw new Error('EPERM');
      }); // .update -> current
    (fs.existsSync as jest.Mock).mockImplementation((p: string) => p.endsWith('.old'));

    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect((fs.renameSync as jest.Mock).mock.calls[2][0]).toMatch(/\.old$/);
    expect(shell.showItemInFolder).toHaveBeenCalledWith('/tmp/update.zip');
    const { message } = (dialog.showMessageBox as jest.Mock).mock.calls[0][0];
    expect(message).toContain('Unzip');
    expect(message).toContain('Applications');
    expect(message).not.toMatch(/disk image|dmg/i);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('falls back to the manual dialog when ditto fails or the ZIP holds no app', async () => {
    (execFileSync as jest.Mock).mockImplementation(() => {
      throw new Error('ditto: command not found');
    });
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);

    (execFileSync as jest.Mock).mockReset();
    (fs.readdirSync as jest.Mock).mockReturnValue([]);
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('refuses a ZIP with several app bundles', async () => {
    (fs.readdirSync as jest.Mock).mockReturnValue(['A.app', 'B.app']);
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());
    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(dialog.showMessageBox).toHaveBeenCalled();
  });
});
