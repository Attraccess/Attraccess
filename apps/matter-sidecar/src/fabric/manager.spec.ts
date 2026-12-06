import { MemoryStorageBackend } from '../storage/backend';
import { FabricManager } from './manager';

describe('FabricManager', () => {
  const setup = () =>
    new FabricManager({
      matterPort: 0,
      logger: () => undefined,
      onFabricChanged: () => undefined,
      createController: () => {
        throw new Error('no controller in this test');
      },
    });

  it('refuses a new fabric operation while a detach waits for its listeners', async () => {
    const manager = setup();
    await manager.attach(new MemoryStorageBackend());
    let release!: () => void;
    const listenerRunning = new Promise<void>((started) => {
      manager.onDetach(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
            started();
          }),
      );
    });

    const detached = manager.detach();
    await listenerRunning;
    // Still attached: the controller has not stopped yet.
    expect(manager.attached).toBe(true);
    expect(() => manager.beginExclusive(async () => 'commissioned')).toThrow(
      expect.objectContaining({ code: 'storage_unavailable' }),
    );
    const work = jest.fn(async () => undefined);
    await expect(manager.runExclusive(work)).rejects.toMatchObject({ code: 'storage_unavailable' });
    expect(work).not.toHaveBeenCalled();

    release();
    await detached;
    expect(manager.attached).toBe(false);

    // Attached again, the gate opens.
    await manager.attach(new MemoryStorageBackend());
    await expect(manager.runExclusive(async () => 'done')).resolves.toBe('done');
  });
});
