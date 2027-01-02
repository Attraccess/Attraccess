import { execFile, spawn } from 'child_process';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import type { ChildProcess } from 'child_process';
import { ForegroundAppInfo, SystemMetricsAdapter } from '../types';
import { startUsbWatcher } from '../usb-watcher';

// Writes a Swift script to tmp and returns the path.
// The script subscribes to NSWorkspace.didActivateApplicationNotification and prints
// "pid|name|bundleId" to stdout on every foreground-app change, plus the initial app.
function writeForegroundScript(): string {
  const script = `
import AppKit
import Foundation

NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification,
    object: nil,
    queue: nil
) { notification in
    if let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
        print("\\(app.processIdentifier)|\\(app.localizedName ?? "")|\\(app.bundleIdentifier ?? "")")
        fflush(stdout)
    }
}
if let front = NSWorkspace.shared.frontmostApplication {
    print("\\(front.processIdentifier)|\\(front.localizedName ?? "")|\\(front.bundleIdentifier ?? "")")
    fflush(stdout)
}
RunLoop.main.run()
`;
  const scriptPath = path.join(os.tmpdir(), 'attraccess-companion-foreground.swift');
  fs.writeFileSync(scriptPath, script, 'utf8');
  return scriptPath;
}

/**
 * /usr/bin/swift exists on every Mac, but without Apple's developer tools running it opens a dialog that asks to
 * install them. `xcode-select -p` only answers.
 */
function hasDeveloperTools(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('xcode-select', ['-p'], (error, stdout) => resolve(!error && fs.existsSync(String(stdout).trim())));
  });
}

export class MacosMetricsAdapter extends SystemMetricsAdapter {
  private foregroundProc: ChildProcess | null = null;
  private usbStop: (() => void) | null = null;
  private lastForeground: ForegroundAppInfo | null = null;
  /** Counts start() and stop(), so that a start() that is still waiting knows it was overtaken. */
  private run = 0;
  private missingToolsLogged = false;

  async start(reportForeground = true): Promise<void> {
    // USB: libusb events via 'usb' package
    this.usbStop = startUsbWatcher(
      (d) => this.emit('usbDeviceAdded', d),
      (d) => this.emit('usbDeviceRemoved', d),
    );

    if (!reportForeground) return;

    // Foreground: NSWorkspace.didActivateApplicationNotification via Swift subprocess.
    const run = ++this.run;
    const hasTools = await hasDeveloperTools();
    if (run !== this.run) return;
    if (!hasTools) {
      if (!this.missingToolsLogged) console.warn("[companion] the open program needs Apple's Command Line Tools");
      this.missingToolsLogged = true;
      return;
    }
    // The server forgets the program when the connection drops, so a new start reports it again.
    this.lastForeground = null;
    const scriptPath = writeForegroundScript();
    this.foregroundProc = spawn('swift', [scriptPath], { stdio: ['ignore', 'pipe', 'ignore'] });

    let buf = '';
    this.foregroundProc.stdout?.setEncoding('utf8');
    this.foregroundProc.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const app = parseForegroundLine(line);
        if (!foregroundEqual(app, this.lastForeground)) {
          this.lastForeground = app;
          this.emit('foregroundAppChanged', app);
        }
      }
    });
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    this.foregroundProc.on('error', () => {}); // swift unavailable — no foreground events
  }

  stop(): void {
    this.run++;
    this.foregroundProc?.kill();
    this.foregroundProc = null;
    this.usbStop?.();
    this.usbStop = null;
  }
}

function parseForegroundLine(line: string): ForegroundAppInfo | null {
  const [pidStr, name, bundleId] = line.split('|');
  const pid = parseInt(pidStr, 10);
  if (isNaN(pid)) return null;
  return { pid, name: name ?? '', bundleId: bundleId || undefined };
}

function foregroundEqual(a: ForegroundAppInfo | null, b: ForegroundAppInfo | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.pid === b.pid && a.name === b.name;
}
