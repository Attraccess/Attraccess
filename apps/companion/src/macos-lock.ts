import * as path from 'path';
import * as os from 'os';
import * as fsp from 'fs/promises';
import { replaceFile } from './replace-file';

// ─── Accessibility permission ─────────────────────────────────────────────────

/**
 * Returns true if the app has Accessibility permission (needed for full
 * keyboard/mouse event capture via CGEventTap).
 * Always returns true on non-macOS.
 */
export function hasAccessibilityPermission(): boolean {
  if (process.platform !== 'darwin') return true;
  try {
    const { systemPreferences } = require('electron') as typeof import('electron');
    return systemPreferences.isTrustedAccessibilityClient(false);
  } catch {
    return false;
  }
}

/**
 * Triggers the macOS Accessibility permission prompt.
 * No-op on non-macOS.
 */
export function promptAccessibilityPermission(): void {
  if (process.platform !== 'darwin') return;
  try {
    const { systemPreferences, shell } = require('electron') as typeof import('electron');
    // Registers the app in TCC so it appears in the Accessibility list
    systemPreferences.isTrustedAccessibilityClient(true);
    // Open directly to the Accessibility pane — user just needs to toggle the switch
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  } catch {
    // ignore — test env or non-Electron runtime
  }
}

// ─── Launchd user agent ───────────────────────────────────────────────────────

const LAUNCH_AGENTS_DIR = path.join(os.homedir(), 'Library', 'LaunchAgents');
export const LAUNCH_AGENT_PLIST = path.join(LAUNCH_AGENTS_DIR, 'com.attraccess.companion.plist');

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildPlist(execPath: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>com.attraccess.companion</string>
\t<key>ProgramArguments</key>
\t<array>
\t\t<string>${escapeXml(execPath)}</string>
\t</array>
\t<key>RunAtLoad</key>
\t<true/>
</dict>
</plist>
`;
}

/**
 * Writes ~/Library/LaunchAgents/com.attraccess.companion.plist so the
 * companion app starts automatically on login.
 * No-op on non-macOS.
 */
export async function installLaunchAgent(execPath: string): Promise<void> {
  if (process.platform !== 'darwin') return;
  await fsp.mkdir(LAUNCH_AGENTS_DIR, { recursive: true });
  await fsp.writeFile(LAUNCH_AGENT_PLIST, buildPlist(execPath), 'utf-8');
}

/**
 * Escapes the path in an agent file that was written with a bare `&` or `<`, which launchd cannot read. A missing or
 * readable file is left alone.
 * No-op on non-macOS.
 */
export async function repairLaunchAgent(): Promise<void> {
  if (process.platform !== 'darwin') return;
  const content = await fsp.readFile(LAUNCH_AGENT_PLIST, 'utf-8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
  // The first argument only: others may follow it, and other arrays may come before.
  const program = /(<key>ProgramArguments<\/key>\s*<array>\s*<string>)((?:(?!<\/string>)[\s\S])*)(?=<\/string>)/;
  const value = content === null ? undefined : program.exec(content)?.[2];
  if (content === null || value === undefined || !/<|&(?!(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(value))
    return;
  await replaceFile(
    LAUNCH_AGENT_PLIST,
    content.replace(program, (_all, start: string) => start + escapeXml(value)),
  );
}

/**
 * Returns true if the launchd agent plist has already been installed.
 */
export async function isLaunchAgentInstalled(): Promise<boolean> {
  try {
    await fsp.access(LAUNCH_AGENT_PLIST);
    return true;
  } catch {
    return false;
  }
}
