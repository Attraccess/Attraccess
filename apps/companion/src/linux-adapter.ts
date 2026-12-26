import { spawn } from 'child_process';
import type { App } from 'electron';
import { app } from 'electron';
import * as fs from 'fs';
import type { OsAdapter } from './platform-adapter';
import {
  tryLockSession,
  installDesktopAutostart,
  repairDesktopAutostart,
  tryVtLock,
  releaseVtLock,
} from './linux-lock';

/**
 * The file to start at login. In an AppImage, app.getPath('exe') is the Electron binary inside the read-only mount,
 * which is gone after the app quits; APPIMAGE names the .AppImage file itself.
 */
function startupTarget(app: App): string {
  return process.env.APPIMAGE || app.getPath('exe');
}

/**
 * Starts `exe` with this process's arguments after this process has exited. Not `app.relaunch`: its child runs with
 * no_new_privs, under which an AppImage cannot mount itself, and naming `execPath` there drops the arguments.
 * The shell closes fd 3, the pipe that keeps the old AppImage's mount process running.
 */
function startAfterExit(exe: string): Promise<void> {
  const script = 'exec 3<&-; while kill -0 "$0" 2>/dev/null; do sleep 1; done; exec "$@"';
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', script, String(process.pid), exe, ...process.argv.slice(1)], {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', reject);
    child.on('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export class LinuxAdapter implements OsAdapter {
  readonly updateExtension = '';
  async tryOsLock(): Promise<boolean> {
    const [sessionLocked] = await Promise.all([tryLockSession(), tryVtLock().catch(() => false)]);
    return sessionLocked;
  }

  onUnlock(): void {
    releaseVtLock();
  }

  installStartupEntry(app: App): Promise<void> {
    return installDesktopAutostart(startupTarget(app));
  }

  repairStartupEntry(app: App): Promise<void> {
    return repairDesktopAutostart(startupTarget(app), [app.getPath('temp'), '/tmp']);
  }

  permissionsStatus() {
    return { needed: false, accessibility: true } as const;
  }

  requestPermissions(): void {
    // no special permissions required on Linux
  }

  lockShortcuts(): readonly string[] {
    return [
      'CommandOrControl+Q',
      'CommandOrControl+W',
      'Alt+F4',
      'Super',
      'Super+D', // Show desktop (GNOME/KDE)
      'Super+E', // File manager (KDE)
      'Control+Alt+T', // Terminal
      'Control+Alt+D', // Show desktop (GNOME alt path)
      'Alt+F2', // Run dialog (KDE / older GNOME)
      'Control+Escape', // App menu / task manager
      // Alt+Tab is OS-reserved — registration will fail silently
      // VT switch keys — blocked at kernel level via VT_LOCKSWITCH;
      // also registered here for Wayland compositors that surface them to the app
      'Control+Alt+F1',
      'Control+Alt+F2',
      'Control+Alt+F3',
      'Control+Alt+F4',
      'Control+Alt+F5',
      'Control+Alt+F6',
      'Control+Alt+F7',
      'Control+Alt+F8',
      'Control+Alt+F9',
      'Control+Alt+F10',
      'Control+Alt+F11',
      'Control+Alt+F12',
    ];
  }

  async applyUpdate(dest: string, _version: string, allowQuit: () => void): Promise<void> {
    // Writing into the mount fails with EROFS, so replace the .AppImage file (see startupTarget).
    const exePath = process.env.APPIMAGE || app.getPath('exe');
    let target = exePath;
    try {
      // Atomic in-place replace: write to a sibling temp file then rename so a crash
      // mid-operation never leaves exePath truncated. rename(2) within the same
      // filesystem is atomic, so the old binary or the new one is always fully in place.
      const tmpDest = `${exePath}.tmp`;
      fs.copyFileSync(dest, tmpDest);
      fs.chmodSync(tmpDest, 0o755);
      fs.renameSync(tmpDest, exePath);
      try {
        fs.unlinkSync(dest);
      } catch {
        /* best-effort cleanup */
      }
    } catch (err) {
      console.error('[companion] failed to replace AppImage in-place, running from temp path:', err);
      try {
        fs.chmodSync(dest, 0o755);
      } catch {
        /* ignore */
      }
      target = dest;
    }
    await startAfterExit(target);
    allowQuit();
    app.quit();
  }
}
