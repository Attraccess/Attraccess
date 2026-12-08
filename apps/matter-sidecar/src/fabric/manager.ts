import type { fabricStatusSchema } from '@attraccess/matter-contract';
import type { ServerNode } from '@matter/main';
import type { z } from 'zod';
import { ApiError } from '../api-error';
import type { Logger } from '../logger';
import type { MatterStorageBackend } from '../storage/backend';
import { advanceCounters, CONTROLLER_NODE_ID, readFabricFacts, type FabricFacts } from '../storage/records';
import { MatterController, type ControllerOptions } from './controller';

export type FabricStatus = z.infer<typeof fabricStatusSchema>;

export type FabricManagerOptions = {
  matterPort: number;
  logger: Logger;
  /** Publishes `fabric.changed`: the fabric was created, or a node joined or left it. */
  onFabricChanged: (payload: Pick<FabricStatus, 'state' | 'fabricId'>) => void;
  now?: () => Date;
  /** Test seam: builds the matter.js controller. */
  createController?: (options: ControllerOptions) => MatterController;
  /** The Bluetooth of the controller: remote carriers only (see `RemoteBle`). */
  ble?: ControllerOptions['ble'];
};

const errorName = (error: unknown) => (error instanceof Error ? error.name : 'unknown');
/** How long a detach waits for the running fabric operation before it stops the controller anyway. */
const DETACH_WAIT_MS = 10_000;

export const storageUnavailable = () =>
  new ApiError('storage_unavailable', 'No Matter storage is attached: Matter is paused until the plugin attaches it.');

type Attachment = { backend: MatterStorageBackend; fabric: FabricFacts | null; nodeIdFloor: number };

/**
 * Runs the controller on the attached storage. Without storage there is no Matter networking at all and every operation
 * answers `storage_unavailable`. At most one fabric-mutating operation runs at a time. Nothing here creates a fabric
 * unless an administrator-driven `create` asks for it.
 */
export class FabricManager {
  #attached: Attachment | undefined;
  #controller: MatterController | undefined;
  /** The operation holding the single-flight gate. */
  #running: Promise<unknown> | undefined;
  /** Attaches and detaches run one after another. */
  #transition: Promise<unknown> = Promise.resolve();
  #closed = false;
  /** A detach is under way: the storage is still attached, but no new fabric operation may start. */
  #releasing = false;
  readonly #changeListeners = new Set<(status: FabricStatus) => void>();
  readonly #controllerObservers = new Set<(node: ServerNode) => () => void>();
  readonly #detachListeners = new Set<() => Promise<void> | void>();

  constructor(private readonly options: FabricManagerOptions) {}

  /** Calls `listener` after every announced change of the fabric (create, commission, removal). */
  onFabricChange(listener: (status: FabricStatus) => void): void {
    this.#changeListeners.add(listener);
  }

  /** Calls `listener` when the storage is being detached, before the controller stops. */
  onDetach(listener: () => Promise<void> | void): void {
    this.#detachListeners.add(listener);
  }

  /**
   * Calls `observer` with every controller node before it starts (attach, create), so it sees the first reports of the
   * peers. The function it returns is called when that node stops.
   */
  onController(observer: (node: ServerNode) => () => void): void {
    this.#controllerObservers.add(observer);
  }

  /** The sidecar logger, for the node operations served next to this manager. */
  get logger(): Logger {
    return this.options.logger;
  }

  /** The running controller, for the node operations and the test-only commissioning harness. */
  get controller(): MatterController | undefined {
    return this.#controller;
  }

  get attached(): boolean {
    return this.#attached !== undefined;
  }

  /** The attached storage; throws `storage_unavailable` while there is none. */
  get backend(): MatterStorageBackend {
    return this.#require().backend;
  }

  /** The fabric of the attached storage, or null while there is none (or nothing is attached). */
  get fabricId(): string | null {
    return this.#attached?.fabric?.fabricId ?? null;
  }

  status(): FabricStatus {
    const { fabric } = this.#require();
    return fabric
      ? { state: 'initialized', ...fabric }
      : { state: 'uninitialized', fabricId: null, rootCertFingerprint: null };
  }

  /**
   * Takes over the storage: advances the counters and, when it holds a fabric, resumes the controller. Throws when
   * Matter cannot start from it; nothing is attached then.
   */
  attach(backend: MatterStorageBackend): Promise<FabricStatus> {
    return this.#serial(async () => {
      if (this.#closed) throw new ApiError('sidecar_unavailable', 'The Matter sidecar is shutting down.');
      await this.#release();
      const nodeIdFloor = await advanceCounters(backend, this.options.now?.() ?? new Date());
      const fabric = await readFabricFacts(backend);
      this.#attached = { backend, fabric, nodeIdFloor };
      if (fabric) {
        try {
          await this.#resume(this.#attached, fabric);
        } catch (error) {
          this.#attached = undefined;
          this.options.logger('error', 'the Matter controller could not start from the storage', {
            error: errorName(error),
          });
          throw new ApiError('internal_error', 'The Matter controller could not start from the stored fabric.');
        }
      }
      this.options.logger('info', 'matter storage attached', { fabric: fabric !== null });
      return this.status();
    });
  }

  /**
   * Pauses Matter and forgets the storage. Safe to call when nothing is attached, or when the storage is gone. With a
   * `backend`, only that attachment is released: a late detach never takes away a newer one.
   */
  detach(backend?: MatterStorageBackend): Promise<void> {
    return this.#serial(async () => {
      if (backend && this.#attached?.backend !== backend) return;
      await this.#release();
    });
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.detach();
  }

  #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#transition.then(work, work);
    this.#transition = run.catch(() => undefined);
    return run;
  }

  async #release(): Promise<void> {
    if (!this.#attached) return;
    // From here on no new fabric operation starts: it would run on a controller that is about to stop.
    this.#releasing = true;
    try {
      for (const listener of this.#detachListeners) {
        try {
          await listener();
        } catch {
          // A listener that cannot wind down never keeps the controller running.
        }
      }
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        this.#running?.catch(() => undefined),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, DETACH_WAIT_MS);
          timer.unref();
        }),
      ]);
      clearTimeout(timer);
      // The controller writes what it still buffers while it closes; with the storage gone those writes just fail.
      await this.#stopController().catch((error: unknown) =>
        this.options.logger('warn', 'the Matter controller did not stop cleanly', { error: errorName(error) }),
      );
      this.#attached = undefined;
    } finally {
      this.#releasing = false;
    }
    this.options.logger('info', 'matter storage detached; Matter is paused');
  }

  #require(): Attachment {
    if (!this.#attached) throw storageUnavailable();
    return this.#attached;
  }

  /** Throws unless a new fabric operation may start now. */
  #requireIdle(): void {
    if (this.#closed) throw new ApiError('sidecar_unavailable', 'The Matter sidecar is shutting down.');
    this.#require();
    if (this.#releasing) throw storageUnavailable();
    if (this.#running) throw new ApiError('busy', 'Another fabric operation is in progress. Try again in a moment.');
  }

  // --- single-flight gate ---------------------------------------------------------------------

  async #exclusive<T>(work: () => Promise<T>): Promise<T> {
    this.#requireIdle();
    const running = work();
    this.#running = running;
    try {
      return await running;
    } finally {
      this.#running = undefined;
    }
  }

  /** Runs `work` inside the single-flight gate (commissioning, removal and sharing use it). */
  runExclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.#exclusive(work);
  }

  /**
   * Takes the gate now, or throws `busy` / `sidecar_unavailable` at once, and holds it until `work` settles. For
   * operations that outlive their request (commissioning). The returned promise settles with the work and never
   * rejects unhandled: callers must handle the result themselves.
   */
  beginExclusive<T>(work: () => Promise<T>): Promise<T> {
    this.#requireIdle();
    return this.#exclusive(work);
  }

  /** Announces a change of the fabric's devices: publishes `fabric.changed`. */
  announce(): void {
    if (!this.#attached) return;
    const status = this.status();
    this.options.onFabricChanged({ state: status.state, fabricId: status.fabricId });
    for (const listener of this.#changeListeners) {
      try {
        listener(status);
      } catch {
        // A listener keeps caches; it never fails the change itself.
      }
    }
  }

  // --- controller lifecycle ---------------------------------------------------------------------

  async #resume(attachment: Attachment, fabric: FabricFacts): Promise<void> {
    const controller = this.#newController(attachment);
    try {
      await controller.start();
      const loaded = await controller.loadedFacts();
      if (loaded?.fabricId !== fabric.fabricId || loaded.rootCertFingerprint !== fabric.rootCertFingerprint) {
        throw new Error('The fabric matter.js loaded is not the stored fabric.');
      }
      this.#controller = controller;
    } catch (error) {
      await controller.stop().catch(() => undefined);
      throw error;
    }
  }

  #newController(attachment: Attachment): MatterController {
    const observe = (node: ServerNode) => {
      const releases = [...this.#controllerObservers].map((observer) => {
        try {
          return observer(node);
        } catch {
          return () => undefined;
        }
      });
      return () => {
        for (const release of releases) release();
      };
    };
    const options: ControllerOptions = {
      backend: attachment.backend,
      nodeIdFloor: attachment.nodeIdFloor,
      port: this.options.matterPort,
      observe,
      ble: this.options.ble,
    };
    return this.options.createController?.(options) ?? new MatterController(options);
  }

  async #stopController(): Promise<void> {
    const controller = this.#controller;
    this.#controller = undefined;
    await controller?.stop();
  }

  // --- fabric.create ---------------------------------------------------------------------------

  create(label: string): Promise<FabricStatus> {
    return this.#exclusive(async () => {
      const attachment = this.#require();
      if (attachment.fabric) throw new ApiError('fabric_exists', 'A fabric already exists.');
      const controller = this.#newController(attachment);
      try {
        await controller.start();
        const facts = await controller.createFabric(label);
        // A detach that gave up waiting for this create must not be left with a running controller.
        if (this.#attached !== attachment) throw storageUnavailable();
        this.#controller = controller;
        attachment.fabric = facts;
      } catch (error) {
        await controller.stop().catch(() => undefined);
        // There was no fabric before, so dropping what this attempt wrote restores the storage.
        await attachment.backend.commit([{ type: 'clear', context: [CONTROLLER_NODE_ID] }]).catch(() => undefined);
        this.options.logger('error', 'the fabric could not be created', { error: errorName(error) });
        if (this.#attached !== attachment) throw storageUnavailable();
        throw new ApiError('internal_error', 'The fabric could not be created. No state was changed.');
      }
      this.announce();
      return this.status();
    });
  }
}
