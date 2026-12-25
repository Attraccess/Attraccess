/**
 * The program line of the two Linux autostart files: `Exec=` of the XDG .desktop entry and `ExecStart=` of the systemd
 * unit. The path is where somebody put the AppImage, so it can hold any character, and the two formats quote
 * differently.
 */

export interface ExecValue {
  /** The file the line starts, as a plain path. */
  program: string;
  /** Whatever follows it, in the same form as it was read. */
  rest: string;
}

// Both formats only take a plain program path: it is handed to a shell as an argument where they would refuse it.
const DESKTOP_SHELL = '/bin/sh -c "exec \\"\\$0\\" \\"\\$@\\"" ';
const SYSTEMD_SHELL = '/bin/sh -c "exec \\"$0\\" \\"$@\\"" ';

/** Quoting of one argument of `Exec=`, per the Desktop Entry Specification. */
function desktopArgument(value: string): string {
  return `"${value.replace(/["`$\\]/g, '\\$&').replace(/%/g, '%%')}"`;
}

/** Quoting of one argument of `ExecStart=`, see systemd.service(5) and systemd.unit(5). */
function systemdArgument(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&').replace(/%/g, '%%')}"`;
}

/** Every value of a .desktop file escapes backslashes once more, on top of the quoting of `Exec=`. */
function escapeDesktopValue(value: string): string {
  return value.replace(/\\/g, '\\\\');
}

function unescapeDesktopValue(value: string): string {
  const escapes: Record<string, string> = { s: ' ', n: '\n', t: '\t', r: '\r', '\\': '\\' };
  return value.replace(/\\([sntr\\])/g, (_match, char: string) => escapes[char]);
}

export function desktopExec(program: string, rest = ''): string {
  // GLib looks the program up before it turns `%%` back into `%`, and so finds nothing.
  const shell = program.includes('%') ? DESKTOP_SHELL : '';
  return escapeDesktopValue(shell + desktopArgument(program) + rest);
}

export function systemdExec(program: string, rest = ''): string {
  // systemd refuses quotes and backslashes in the program path, not in arguments. `:` keeps `$` as it is.
  const shell = /["'\\]/.test(program) ? SYSTEMD_SHELL : '';
  return `:${shell}${systemdArgument(program)}${rest}`;
}

/** Splits a command into its program and the rest. `exists` settles old entries, which quoted nothing. */
function splitCommand(command: string, exists: (file: string) => boolean): ExecValue {
  const quoted = /^"((?:\\.|[^"\\])*)"/.exec(command);
  if (quoted) {
    const program = quoted[1].replace(/\\(.)/g, '$1').replace(/%%/g, '%');
    return { program, rest: command.slice(quoted[0].length) };
  }
  // An old entry into an AppImage mount: the folder is named after the start of the file name, spaces included.
  const mounted = /^\/.*?\/\.mount_[^/]*\/attraccess-companion(?=\s|$)/.exec(command);
  if (mounted) return { program: mounted[0], rest: command.slice(mounted[0].length) };
  if (exists(command)) return { program: command, rest: '' };
  const end = command.search(/\s/);
  return end < 0 ? { program: command, rest: '' } : { program: command.slice(0, end), rest: command.slice(end) };
}

export function readDesktopExec(value: string, exists: (file: string) => boolean): ExecValue {
  const command = unescapeDesktopValue(value);
  return splitCommand(command.startsWith(DESKTOP_SHELL) ? command.slice(DESKTOP_SHELL.length) : command, exists);
}

export function readSystemdExec(value: string, exists: (file: string) => boolean): ExecValue {
  const command = value.replace(/^[-@:+!]+/, '');
  return splitCommand(command.startsWith(SYSTEMD_SHELL) ? command.slice(SYSTEMD_SHELL.length) : command, exists);
}
