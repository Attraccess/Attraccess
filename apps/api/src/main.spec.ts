/** The failure path of the process entry point: when it restarts the API and when it only exits. */
describe('main', () => {
  const failure = new Error('onModuleInit failed');

  async function run(recordBootFailure: () => boolean, restartByExit: boolean) {
    const calls: string[] = [];
    const spawn = jest.fn(() => ({ unref: jest.fn() }));
    let exited!: (code: number) => void;
    const exit = new Promise<number>((resolve) => (exited = resolve));
    // A real exit never returns. The first call throws to stop the code after it, like the real one would; the
    // test's restartProcess catches that, and the later exit of main() then just returns.
    let exits = 0;
    jest.spyOn(process, 'exit').mockImplementation(((code: number) => {
      if (exits++ > 0) return undefined;
      calls.push(`exit ${code}`);
      exited(code);
      if (calls.includes('restart')) throw new Error('process.exit');
      return undefined;
    }) as never);

    await jest.isolateModulesAsync(async () => {
      jest.doMock('child_process', () => ({ spawn }));
      jest.doMock('./logging/process-logging', () => ({
        flushBootstrapLogs: jest.fn(),
        shutdownProcessLogging: jest.fn(async () => {
          calls.push('logs closed');
        }),
      }));
      jest.doMock('./plugin-system/plugin.service', () => {
        const { restartProcess } = jest.requireActual('./plugin-system/runtime/restart-process');
        return {
          PluginService: {
            recordBootFailure: jest.fn((error: unknown) => {
              expect(error).toBe(failure);
              calls.push('recorded');
              return recordBootFailure();
            }),
            restartsByExit: () => restartByExit,
            restartProcess: (code: number) => {
              calls.push('restart');
              expect(() => restartProcess(restartByExit, code)).toThrow('process.exit');
            },
          },
        };
      });
      jest.doMock('./main.bootstrap', () => ({
        bootstrap: async () => ({
          app: {
            enableShutdownHooks: jest.fn(),
            init: async () => {
              throw failure;
            },
          },
          shouldGuardPluginLifecycle: true,
        }),
        startListening: jest.fn(),
      }));
      await import('./main');
      await exit;
      await new Promise((resolve) => setImmediate(resolve));
    });
    return { calls, spawn };
  }

  afterEach(() => jest.restoreAllMocks());

  it('restarts by exiting with a failure code after a new quarantine', async () => {
    const { calls, spawn } = await run(() => true, true);

    expect(calls).toEqual(['recorded', 'logs closed', 'restart', 'exit 1']);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('starts a new process when nothing else restarts it', async () => {
    const { calls, spawn } = await run(() => true, false);

    expect(spawn).toHaveBeenCalledWith(process.argv[0], process.argv.slice(1), { detached: true, stdio: 'inherit' });
    expect(calls).toEqual(['recorded', 'logs closed', 'restart', 'exit 1']);
  });

  it('only exits when no plugin was newly quarantined', async () => {
    const { calls, spawn } = await run(() => false, false);

    expect(calls).toEqual(['recorded', 'logs closed', 'exit 1']);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('puts the plugin hooks back once the application has initialized, before it listens', async () => {
    const calls: string[] = [];
    await jest.isolateModulesAsync(async () => {
      jest.doMock('./plugin-system/plugin.service', () => ({
        PluginService: { clearBootGuard: () => calls.push('guard cleared') },
      }));
      jest.doMock('./main.bootstrap', () => ({
        bootstrap: async () => ({
          app: { enableShutdownHooks: jest.fn(), init: async () => calls.push('init') },
          shouldGuardPluginLifecycle: true,
          restoreLifecycleHooks: () => calls.push('hooks restored'),
        }),
        startListening: async () => calls.push('listening'),
      }));
      await import('./main');
      while (!calls.includes('listening')) await new Promise((resolve) => setImmediate(resolve));
    });

    expect(calls).toEqual(['init', 'hooks restored', 'guard cleared', 'listening']);
  });
});
