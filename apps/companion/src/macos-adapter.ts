import type { App } from 'electron';
import { app, dialog, shell } from 'electron';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { OsAdapter } from './platform-adapter';
import { hasAccessibilityPermission, promptAccessibilityPermission, installLaunchAgent } from './macos-lock';

export class MacosAdapter implements OsAdapter {
  readonly updateExtension = '.zip';

  async tryOsLock(): Promise<boolean> {
    // macOS kiosk lock is engaged inside showKioskOverlay() via win.setKiosk(true);
    // there is no separate OS lock step analogous to Win32 LockWorkStation.
    return false;
  }

  installStartupEntry(app: App): Promise<void> {
    return installLaunchAgent(app.getPath('exe'));
  }

  permissionsStatus() {
    return { needed: true, accessibility: hasAccessibilityPermission() };
  }

  requestPermissions(): void {
    promptAccessibilityPermission();
  }

  // setKiosk(true) already blocks Cmd+Tab, Mission Control, Spaces, force-quit,
  // and app-hide via NSApplicationPresentationOptions. These cover the gaps.
  lockShortcuts(): readonly string[] {
    return [
      'CommandOrControl+Q',
      'CommandOrControl+W',
      'CommandOrControl+M', // minimize
      'CommandOrControl+H', // hide
      'CommandOrControl+Space', // Spotlight
      'CommandOrControl+Alt+Space',
      'CommandOrControl+`', // cycle app windows
    ];
  }

  async applyUpdate(dest: string, version: string, allowQuit: () => void): Promise<void> {
    let tmpDir: string | undefined;
    // Derive once so the catch block can reference them for rollback
    const currentApp = process.execPath.replace(/\/Contents\/MacOS\/[^/]+$/, '');
    const newApp = currentApp + '.update';
    const oldApp = currentApp + '.old';
    try {
      // mkdtemp creates a fresh, private folder, so nothing else can place an .app in it before ditto runs
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `attraccess-update-${version}-`));
      // ditto -x -k unpacks the ZIP and keeps the symlinks, permissions and signature of the bundle
      execFileSync('ditto', ['-x', '-k', dest, tmpDir]);
      const apps = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.app'));
      if (apps.length === 0) throw new Error('no .app bundle found in ZIP');
      if (apps.length > 1) throw new Error(`ambiguous ZIP: ${apps.length} .app bundles found`);
      const appInZip = path.join(tmpDir, apps[0]);
      // ditto merges into an existing dst directory; remove first so the new bundle fully replaces the old one
      fs.rmSync(newApp, { recursive: true, force: true });
      execFileSync('ditto', [appInZip, newApp]);
      fs.rmSync(oldApp, { recursive: true, force: true });
      fs.renameSync(currentApp, oldApp);
      fs.renameSync(newApp, currentApp);
      // Swap is complete — cleanup below must not divert into the manual-install fallback
      try {
        fs.rmSync(oldApp, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
      try {
        fs.unlinkSync(dest);
      } catch {
        /* best-effort cleanup */
      }
      app.relaunch({ execPath: process.execPath });
      allowQuit();
      app.quit();
    } catch (err) {
      console.error('[companion] macOS silent update failed, falling back to manual install:', err);
      // Restore the live bundle if it was moved aside before the failure
      try {
        if (!fs.existsSync(currentApp) && fs.existsSync(oldApp)) fs.renameSync(oldApp, currentApp);
      } catch {
        /* best-effort rollback */
      }
      // Keep the new bundle if the rollback failed too: then it is the only complete copy at a known path
      try {
        if (fs.existsSync(currentApp)) fs.rmSync(newApp, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
      try {
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        /* best-effort */
      }
      shell.showItemInFolder(dest);
      await dialog.showMessageBox({
        type: 'info',
        title: 'Attraccess Companion — Install Update Manually',
        message: `Version ${version} could not be installed automatically.\n\nThe downloaded ZIP is shown in Finder. Unzip it, drag "Attraccess Companion" into your Applications folder to replace the existing app, then open it again.`,
        buttons: ['OK'],
      });
    }
  }
}
