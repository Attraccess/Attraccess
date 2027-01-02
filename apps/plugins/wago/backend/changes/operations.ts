/** Work on a controller over SSH: one operation at a time per controller, with a login that is pinned to its host key. */
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { isReady, type WagoAccessService } from '../access/access';
import type { WagoController } from '../controllers/entity';
import { BUSY, setupLock, withControllerLock, type ControllerLock } from '../runtime/device-operations';
import { runScript, type ScriptOptions, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { openWagoStorage, type WagoManagedAccessRow } from '../storage';
import { parseSwitchStatus, switchStatusScript, type SwitchStatus } from './device-scripts';

const OPERATION_MS = 60 * 60_000;
/** How long a stopping server waits for its operations to end and give their locks back. */
const STOP_MS = 5_000;
export const SETUP_AGAIN = 'Set the controller up again first.';

export class BusyException extends ConflictException {
  constructor() {
    super('Another operation is running on this controller. Try again when it finishes.');
  }
}

export interface Target {
  controller: WagoController;
  access: WagoManagedAccessRow;
}

/** Runs while the controller is locked, after the request that started it was answered. */
export type Follow = (lock: ControllerLock) => Promise<void>;

export class WagoControllerOperations {
  private readonly active = new Set<number>();
  private readonly running = new Set<Promise<unknown>>();
  private readonly shutdown = new AbortController();

  constructor(
    private readonly context: PluginContext,
    private readonly access: WagoAccessService,
  ) {}

  private get storage() {
    return openWagoStorage(this.context);
  }

  get stopping(): boolean {
    return this.shutdown.signal.aborted;
  }

  isActive(controllerId: number): boolean {
    return this.active.has(controllerId);
  }

  async stop(): Promise<void> {
    this.shutdown.abort();
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise((resolve) => (timer = setTimeout(resolve, STOP_MS)));
    await Promise.race([Promise.allSettled(this.running), limit]);
    clearTimeout(timer);
  }

  async target(controllerId: number): Promise<Target> {
    const controller = await this.storage.controllers.get(controllerId);
    if (!controller || controller.trustState !== 'claimed') throw new NotFoundException('controller not found');
    const access = await this.access.latest(controllerId);
    if (!isReady(access)) throw new ConflictException(SETUP_AGAIN);
    if (await this.storage.commissioningSessions.count({ hardwareId: controller.hardwareId, state: 'running' }))
      throw new ConflictException('This controller is being set up. Try again after the setup finishes.');
    return { controller, access: access as WagoManagedAccessRow };
  }

  /**
   * Runs `start` while nothing else touches the controller and returns once it is done; what it returns goes on in the
   * background, still holding the lock.
   */
  begin(
    controllerId: number,
    keys: string[],
    start: (lock: ControllerLock) => Promise<Follow | undefined>,
  ): Promise<void> {
    if (this.active.has(controllerId)) return Promise.reject(new BusyException());
    this.active.add(controllerId);
    const abort = new AbortController();
    const stop = () => abort.abort();
    this.shutdown.signal.addEventListener('abort', stop, { once: true });
    return new Promise<void>((resolve, reject) => {
      const operation = withControllerLock(
        this.storage.deviceOperations,
        { keys, limitMs: OPERATION_MS, abort },
        async (lock) => {
          const follow = await start(lock);
          resolve();
          await follow?.(lock);
        },
      )
        .then((result) => {
          if (result === BUSY) reject(new BusyException());
        })
        .catch((error) => {
          // After the start, the request is answered and this only reaches the log.
          reject(error);
          if (!this.shutdown.signal.aborted)
            this.context.logger.warn(`WAGO controller ${controllerId}: a change could not be started or followed.`);
        })
        .finally(() => {
          this.shutdown.signal.removeEventListener('abort', stop);
          this.active.delete(controllerId);
          this.running.delete(operation);
        });
      this.running.add(operation);
    });
  }

  keys({ access }: Target, address = access.host): string[] {
    return [setupLock(access.host), setupLock(address), access.fingerprint];
  }

  async run(
    lock: ControllerLock,
    login: SshTarget,
    script: string,
    options: Partial<ScriptOptions> = {},
  ): Promise<string> {
    await lock.assertOwned();
    return runScript(login, script, { timeoutMs: 2 * 60_000, signal: lock.signal, ...options });
  }

  /** A login with the kept key at `address`, with the reasons a person can act on. */
  async login({ access }: Target, address: string, signal: AbortSignal): Promise<SshTarget> {
    const login = await this.access.open(access, address, signal).catch((error) => {
      if (error instanceof WagoSshError && error.failure === 'host-key-changed')
        throw new ConflictException('The device at this address is not this controller.');
      throw new ConflictException('The controller cannot be reached at this address.');
    });
    if (!login)
      throw new ConflictException('The controller does not accept the stored access any more. Set it up again.');
    return login;
  }

  async status(lock: ControllerLock, login: SshTarget): Promise<SwitchStatus> {
    return parseSwitchStatus(await this.run(lock, login, switchStatusScript(), { timeoutMs: 45_000 }));
  }
}
