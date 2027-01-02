// jest.mock is hoisted before imports — keep it here.
/* eslint-disable import-x/first */
jest.mock('electron', () => ({
  app: { getLocale: () => 'en-US', relaunch: jest.fn(), quit: jest.fn() },
  dialog: { showMessageBox: jest.fn().mockResolvedValue({ response: 0 }) },
  shell: { showItemInFolder: jest.fn() },
}));

jest.mock('child_process', () => ({
  execFileSync: jest.fn(),
}));

jest.mock('fs', () => ({
  mkdtempSync: jest.fn(),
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
  repairLaunchAgent: jest.fn(),
}));

import { MacosAdapter } from './macos-adapter';
import { app, dialog, shell } from 'electron';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import { repairLaunchAgent } from './macos-lock';
/* eslint-enable import-x/first */

const APP = '/Applications/Attraccess Companion.app';
const TMP = '/private/tmp/attraccess-update-2.0.0-abc123';
const realExecPath = process.execPath;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(process, 'execPath', {
    value: `${APP}/Contents/MacOS/Attraccess Companion`,
    configurable: true,
  });
  (fs.mkdtempSync as jest.Mock).mockReturnValue(TMP);
  (fs.readdirSync as jest.Mock).mockReturnValue(['__MACOSX', 'Attraccess Companion.app']);
  (fs.existsSync as jest.Mock).mockReturnValue(true);
  (fs.renameSync as jest.Mock).mockReset();
  (fs.rmSync as jest.Mock).mockReset();
  (execFileSync as jest.Mock).mockReset();
});

afterAll(() => {
  Object.defineProperty(process, 'execPath', { value: realExecPath, configurable: true });
});

const removed = () => (fs.rmSync as jest.Mock).mock.calls.map(([target]) => target);
// .update is removed once before the copy (ditto merges into an existing folder) and once more on failure.
const updateRemovals = () => removed().filter((target) => target === `${APP}.update`).length;

describe('MacosAdapter.applyUpdate', () => {
  it('updates from a ZIP', () => {
    expect(new MacosAdapter().updateExtension).toBe('.zip');
  });

  it('unpacks the ZIP with ditto -x -k into a private temp folder, swaps the bundle and relaunches', async () => {
    const allowQuit = jest.fn();
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', allowQuit);

    expect(fs.mkdtempSync).toHaveBeenCalledWith(expect.stringMatching(/attraccess-update-2\.0\.0-$/));
    expect((execFileSync as jest.Mock).mock.calls).toEqual([
      ['ditto', ['-x', '-k', '/tmp/update.zip', TMP]],
      ['ditto', [`${TMP}/Attraccess Companion.app`, `${APP}.update`]],
    ]);
    expect((fs.renameSync as jest.Mock).mock.calls).toEqual([
      [APP, `${APP}.old`],
      [`${APP}.update`, APP],
    ]);
    expect(removed()).toEqual(expect.arrayContaining([`${APP}.old`, TMP]));
    expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/update.zip');
    expect(allowQuit.mock.invocationCallOrder[0]).toBeLessThan((app.quit as jest.Mock).mock.invocationCallOrder[0]);
    expect(app.relaunch).toHaveBeenCalledWith({ execPath: `${APP}/Contents/MacOS/Attraccess Companion` });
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

  it('rolls back the old bundle, cleans up and shows the manual dialog when the swap fails', async () => {
    let live = true;
    (fs.renameSync as jest.Mock)
      .mockImplementationOnce(() => {
        live = false; // current -> .old
      })
      .mockImplementationOnce(() => {
        throw new Error('EPERM'); // .update -> current
      })
      .mockImplementationOnce(() => {
        live = true; // rollback .old -> current
      });
    (fs.existsSync as jest.Mock).mockImplementation((p: string) => (p === APP ? live : p.endsWith('.old')));

    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect((fs.renameSync as jest.Mock).mock.calls[2]).toEqual([`${APP}.old`, APP]);
    expect(updateRemovals()).toBe(2);
    expect(removed()).toContain(TMP);
    expect(shell.showItemInFolder).toHaveBeenCalledWith('/tmp/update.zip');
    const { message } = (dialog.showMessageBox as jest.Mock).mock.calls[0][0];
    expect(message).toContain('could not be installed automatically');
    expect(message).toContain('Unzip');
    expect(message).toContain('Applications');
    expect(message).not.toMatch(/disk image|dmg/i);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('keeps the new bundle when the rollback fails too', async () => {
    (fs.renameSync as jest.Mock)
      .mockImplementationOnce(() => undefined)
      .mockImplementation(() => {
        throw new Error('EPERM');
      });
    (fs.existsSync as jest.Mock).mockImplementation((p: string) => p !== APP);

    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect(updateRemovals()).toBe(1);
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
  });

  it('falls back to the manual dialog when ditto fails, and cleans the temp folder', async () => {
    (execFileSync as jest.Mock).mockImplementation(() => {
      throw new Error('ditto: invalid archive');
    });
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(removed()).toContain(TMP);
    expect(shell.showItemInFolder).toHaveBeenCalledWith('/tmp/update.zip');
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it.each([
    ['no app bundle', ['__MACOSX']],
    ['several app bundles', ['A.app', 'B.app']],
  ])('refuses a ZIP with %s', async (_case, entries) => {
    (fs.readdirSync as jest.Mock).mockReturnValue(entries);
    await new MacosAdapter().applyUpdate('/tmp/update.zip', '2.0.0', jest.fn());

    expect((execFileSync as jest.Mock).mock.calls).toHaveLength(1); // only the unpack
    expect(fs.renameSync).not.toHaveBeenCalled();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(app.quit).not.toHaveBeenCalled();
  });
});

it('repairs the launch agent', async () => {
  await new MacosAdapter().repairStartupEntry();
  expect(repairLaunchAgent).toHaveBeenCalledTimes(1);
});
