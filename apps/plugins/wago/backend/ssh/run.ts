import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';

export interface RunOptions {
  timeoutMs: number;
  /** Written to stdin before `file`. */
  input?: string | Buffer;
  /** Streamed to stdin after `input`. */
  file?: string;
  env?: Record<string, string>;
  signal?: AbortSignal;
  maxOutputBytes?: number;
}

export interface RunResult {
  /** null when the process was stopped before it exited. */
  code: number | null;
  stdout: string;
  /** The end of stderr, kept for classification only: it never leaves the server process. */
  stderr: string;
  stopped: 'timeout' | 'aborted' | 'output-limit' | 'missing' | null;
}

/** What a local command gets of the server's environment: none of its secrets. */
function inheritedEnvironment(): Record<string, string> {
  const names = Object.keys(process.env).filter((name) => /^(PATH|HOME|LANG|LC_[A-Z_]+|TMPDIR)$/.test(name));
  return Object.fromEntries(names.map((name) => [name, process.env[name] ?? '']));
}

/** Runs one local command and reports how it ended. It never throws for a failed command. */
export function run(command: string, args: string[], options: RunOptions): Promise<RunResult> {
  const limit = options.maxOutputBytes ?? 65_536;
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: { ...inheritedEnvironment(), ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let stopped: RunResult['stopped'] = null;
    let settled = false;
    const stop = (reason: RunResult['stopped']) => {
      if (stopped || settled) return;
      stopped = reason;
      child.kill();
      setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, 1000).unref();
    };
    const timer = setTimeout(() => stop('timeout'), options.timeoutMs);
    const abort = () => stop('aborted');
    options.signal?.addEventListener('abort', abort, { once: true });
    const stream = options.file ? createReadStream(options.file) : null;
    const done = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      stream?.destroy();
      resolve({ code: stopped ? null : code, stdout: Buffer.concat(stdout).toString('utf8'), stderr, stopped });
    };
    // A controller may close stdin before it exits; that is reported through the exit code.
    child.stdin.on('error', () => undefined);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) stop('output-limit');
      else stdout.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-8192);
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') stopped = 'missing';
      done(null);
    });
    child.on('close', done);
    if (options.signal?.aborted) abort();
    if (!stream) child.stdin.end(options.input);
    else {
      stream.on('error', () => stop('aborted'));
      if (options.input) child.stdin.write(options.input);
      stream.pipe(child.stdin);
    }
  });
}
