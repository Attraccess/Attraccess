import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';
import { ForegroundAppInfo, SystemMetricsAdapter } from '../types';
import { startUsbWatcher } from '../usb-watcher';

/**
 * Prints "pid|name" of the foreground window on every change, and an empty line when there is none. One process for as
 * long as the companion runs it: compiling the type takes too long to repeat, and it ends by itself when the companion
 * is gone.
 * ponytail: it asks twice a second, Win32 SetWinEventHook would need a native message pump.
 */
function foregroundScript(companionPid: number): string {
  return `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int lpdwProcessId);
}
'@
$companion = Get-Process -Id ${companionPid} -ErrorAction SilentlyContinue
$last = $null
while ($companion -and -not $companion.HasExited) {
  $processId = 0
  [Win32]::GetWindowThreadProcessId([Win32]::GetForegroundWindow(), [ref]$processId) | Out-Null
  $process = if ($processId) { Get-Process -Id $processId -ErrorAction SilentlyContinue }
  $line = if ($process) { "$($process.Id)|$($process.ProcessName)" } else { '' }
  if ($line -cne $last) {
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
    $last = $line
  }
  Start-Sleep -Milliseconds 500
}`;
}

export class WindowsMetricsAdapter extends SystemMetricsAdapter {
  private foregroundProc: ChildProcess | null = null;
  private usbStop: (() => void) | null = null;
  private lastForeground: ForegroundAppInfo | null = null;
  private failureLogged = false;

  async start(reportForeground = true): Promise<void> {
    // USB: libusb events via 'usb' package
    this.usbStop = startUsbWatcher(
      (d) => this.emit('usbDeviceAdded', d),
      (d) => this.emit('usbDeviceRemoved', d),
    );

    if (!reportForeground) return;

    // No shell: the line breaks and quotes of the script must reach PowerShell as they are.
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', foregroundScript(process.pid)], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    this.foregroundProc = proc;
    this.lastForeground = null;

    let buf = '';
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const app = parseForegroundLine(line.trim());
        if (!foregroundEqual(app, this.lastForeground)) {
          this.lastForeground = app;
          this.emit('foregroundAppChanged', app);
        }
      }
    });
    const failed = (reason: string) => {
      // After stop() the process is meant to end.
      if (this.foregroundProc !== proc || this.failureLogged) return;
      this.failureLogged = true;
      console.warn(`[companion] the open program is not reported, PowerShell ${reason}`);
    };
    proc.on('error', (err) => failed(`could not be started: ${err.message}`));
    proc.on('exit', (code) => failed(`ended with code ${code}`));
  }

  stop(): void {
    const proc = this.foregroundProc;
    this.foregroundProc = null;
    proc?.kill();
    this.usbStop?.();
    this.usbStop = null;
  }
}

function parseForegroundLine(line: string): ForegroundAppInfo | null {
  const separator = line.indexOf('|');
  const pid = parseInt(line.slice(0, separator), 10);
  if (separator < 0 || isNaN(pid)) return null;
  return { pid, name: line.slice(separator + 1) };
}

function foregroundEqual(a: ForegroundAppInfo | null, b: ForegroundAppInfo | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.pid === b.pid && a.name === b.name;
}
