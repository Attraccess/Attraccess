// Runs OrcaSlicer without a shell, in its own process group, so a time limit or a cancel ends everything it started.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface RunResult {
  exitCode: number | null;
  /** The signal that ended it, if one did. */
  killedBy: NodeJS.Signals | null;
  /** Killed for running too long, or because the request was cancelled. */
  stopped: 'timeout' | 'cancelled' | null;
}

export async function runOrca(
  executable: string,
  args: string[],
  workDir: string,
  { timeoutMs, signal }: { timeoutMs: number; signal: AbortSignal },
): Promise<RunResult> {
  const runtimeDir = join(workDir, 'run');
  await mkdir(runtimeDir, { mode: 0o700 });
  // Orca's own temporary folders go with the job, also when it is killed.
  const tempDir = join(workDir, 'tmp');
  await mkdir(tempDir);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: workDir,
      // A group of its own: AppRun starts further processes.
      detached: true,
      stdio: 'ignore',
      // Nothing of the sidecar's environment, so no token reaches the slicer.
      env: { PATH: process.env['PATH'], HOME: workDir, XDG_RUNTIME_DIR: runtimeDir, TMPDIR: tempDir, LANG: 'C.UTF-8' },
    });
    let stopped: RunResult['stopped'] = null;
    const kill = (why: 'timeout' | 'cancelled') => {
      stopped ??= why;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => kill('timeout'), timeoutMs);
    const onAbort = () => kill('cancelled');
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    child.on('error', (error) => {
      done();
      reject(error);
    });
    child.on('exit', (exitCode, killedBy) => {
      done();
      // Whatever it left running ends with it.
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Nothing left.
      }
      resolve({ exitCode, killedBy, stopped });
    });
  });
}
