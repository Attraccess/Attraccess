import { ConflictException, GoneException } from '@nestjs/common';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import Redis from 'ioredis';
import { GenericContainer, StartedTestContainer } from 'testcontainers';
import { ClusterService } from '../../cluster/cluster.service';
import { MassIntroductionEndReason, MassIntroductionLiveEventType } from './dtos/massIntroductionLiveEvent.dto';
import { MassIntroductionTargetType } from './dtos/massIntroductionSession.dto';
import type { StartMassIntroductionDto } from './dtos/startMassIntroduction.dto';
import type { StoredMassIntroduction } from './mass-introduction-store';
import { MassIntroductionService } from './mass-introduction.service';
import type { MassIntroductionReaderPort } from './mass-introduction.types';

jest.setTimeout(90_000);

const HOUR_MS = 60 * 60_000;
const introducerKey = (userId: number) => `attraccess:mass-introduction:introducer:${userId}`;

const user = (id: number) =>
  ({ id, username: `tutor-${id}`, effectivePermissions: new Set<string>() }) as unknown as AuthenticatedUser;

/** Stops whoever calls `pass()` until `open()`; `reached` resolves when somebody waits there. */
function createGate() {
  let open!: () => void;
  let arrive!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  return {
    open,
    reached,
    pass: () => {
      arrive();
      return opened;
    },
  };
}
type Gate = ReturnType<typeof createGate>;

/**
 * Holds back the write that lists a session for its introducer, which is what makes it visible to other starts:
 * a plain SADD, or a script that gets the introducer's key.
 */
function holdVisibility(client: Redis, gate: Gate): Redis {
  return new Proxy(client, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      if (property !== 'sadd' && property !== 'eval') return value.bind(target);
      return async (...args: unknown[]) => {
        if (args.includes(introducerKey(1))) await gate.pass();
        return value.apply(target, args);
      };
    },
  });
}

/** ATT-1955: however starts on two instances interleave, one introducer keeps one session per target. */
describe('concurrent mass-introduction starts on instances sharing Valkey', () => {
  let container: StartedTestContainer;
  let clientA: Redis;
  let clientB: Redis;
  let ended: Array<{ sessionId: string; reason: string }>;
  /** The readers of the cluster: reader id to the session it is armed for. */
  let armed: Map<number, string>;
  let arm: jest.Mock;
  let disarm: jest.Mock;
  let clockSkewMs: number;

  const instance = (client: Redis): MassIntroductionService => {
    const service = new MassIntroductionService(
      {} as never,
      { isIntroducer: async () => true } as never,
      {} as never,
      { isIntroducer: async () => true } as never,
      {
        emitToIntroducer: (_userId: number, event: { type: string; sessionId: string; reason: string }) => {
          if (event.type === MassIntroductionLiveEventType.ENDED) {
            ended.push({ sessionId: event.sessionId, reason: event.reason });
          }
        },
      } as never,
      {
        findResourceName: async (id: number) => ({ id, name: 'Laser' }),
        findGroupName: async (id: number) => ({ id, name: 'Wood shop' }),
        resourceIdsOfGroup: async () => [5],
      } as never,
      new ClusterService(client),
    );
    service.setReaderPort({ arm, disarm, joined: jest.fn() } as MassIntroductionReaderPort);
    return service;
  };

  const running = (
    service: MassIntroductionService,
    userId = 1,
    target = { type: MassIntroductionTargetType.RESOURCE, id: 5 },
  ): Promise<StoredMassIntroduction[]> => service['store'].findForIntroducer(userId, target);

  /** The one session both instances still know; fails when there is none or more than one. */
  async function onlySession(): Promise<string> {
    const [onA, onB] = await Promise.all([running(instance(clientA)), running(instance(clientB))]);
    expect(onA).toHaveLength(1);
    expect(onB.map(({ id }) => id)).toEqual([onA[0].id]);
    return onA[0].id;
  }

  /** Starts on an instance whose session stays invisible until the gate opens; resolves once it waits there. */
  async function startHeld(client: Redis, dto: StartMassIntroductionDto = { resourceId: 5 }) {
    const gate = createGate();
    const result = instance(holdVisibility(client, gate)).start(user(1), dto);
    await Promise.race([gate.reached, result]);
    return {
      release: () => {
        gate.open();
        return result;
      },
    };
  }

  beforeAll(async () => {
    container = await new GenericContainer('valkey/valkey:9-alpine').withExposedPorts(6379).start();
    clientA = new Redis(container.getMappedPort(6379), container.getHost());
    clientB = new Redis(container.getMappedPort(6379), container.getHost());
  });

  beforeEach(() => {
    ended = [];
    armed = new Map();
    arm = jest.fn(async ({ readerId, sessionId }: { readerId: number; sessionId: string }) => {
      if (armed.has(readerId)) throw new ConflictException('busy');
      armed.set(readerId, sessionId);
      return { readerName: 'Entrance' };
    });
    disarm = jest.fn(({ readerId, sessionId }: { readerId: number; sessionId: string }) => {
      if (armed.get(readerId) === sessionId) armed.delete(readerId);
    });
    clockSkewMs = 0;
    const realNow = Date.now.bind(Date);
    jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockSkewMs);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await clientA.flushall();
  });

  afterAll(async () => {
    clientA?.disconnect();
    clientB?.disconnect();
    await container?.stop();
  });

  it('leaves one session when the first start becomes visible only after the second has finished', async () => {
    const a = await startHeld(clientA);
    clockSkewMs = 1_000; // B starts later.
    const b = await instance(clientB).start(user(1), { resourceId: 5 });
    const { id } = await a.release();

    expect(await onlySession()).toBe(id);
    // Read back from the store, where the number is; it must stay internal.
    expect(await instance(clientB).get(id, 1)).not.toHaveProperty('sequence');
    expect(ended).toEqual([{ sessionId: b.id, reason: MassIntroductionEndReason.CANCELLED }]);
    // The expiry of the ended session is cancelled without the start waiting for it.
    await new Promise(setImmediate);
    expect(await clientB.zrange('attraccess:cluster:deadlines:mass-introduction', 0, -1)).toEqual([id]);
  });

  it.each([
    ['an hour behind', -HOUR_MS],
    ['the same', 0],
    ['an hour ahead', HOUR_MS],
  ])('leaves the session visible last when the clock of its instance is %s', async (_clock, skew) => {
    const b = await startHeld(clientB);
    clockSkewMs = skew;
    const a = await startHeld(clientA);
    const first = await b.release();
    const last = await a.release();

    expect(last.createdAt.getTime() < first.createdAt.getTime()).toBe(skew < 0);
    expect(await onlySession()).toBe(last.id);
  });

  it('leaves one of many sessions started at once on two instances', async () => {
    const services = [instance(clientA), instance(clientB)];
    const started = await Promise.all(
      Array.from({ length: 10 }, (_, index) => services[index % 2].start(user(1), { resourceId: 5 })),
    );

    const staying = await onlySession();
    // Every other session ended exactly once.
    expect(ended.map(({ sessionId }) => sessionId).sort()).toEqual(
      started
        .map(({ id }) => id)
        .filter((id) => id !== staying)
        .sort(),
    );
  });

  it('keeps the other session when the newest start cannot arm its reader', async () => {
    const older = instance(clientA);
    const lookUp = createGate();
    const find = older['store'].findForIntroducer.bind(older['store']);
    jest
      .spyOn(older['store'], 'findForIntroducer')
      .mockImplementationOnce(find)
      .mockImplementationOnce(async (...args) => {
        await lookUp.pass();
        return find(...args);
      });
    const arming = createGate();
    arm.mockImplementationOnce(async () => {
      await arming.pass();
      throw new ConflictException('busy');
    });

    const succeeding = older.start(user(1), { resourceId: 5 });
    await Promise.race([lookUp.reached, succeeding]);
    const failing = instance(clientB).start(user(1), { resourceId: 5, readerId: 3 });
    await arming.reached;
    lookUp.open();
    const { id } = await succeeding;
    arming.open();

    await expect(failing).rejects.toBeInstanceOf(ConflictException);
    expect(await onlySession()).toBe(id);
    expect(ended).toEqual([]);
  });

  it('releases the reader of a losing start that had finished', async () => {
    const a = await startHeld(clientA);
    clockSkewMs = 1_000;
    const b = await instance(clientB).start(user(1), { resourceId: 5, readerId: 3 });
    expect(armed.get(3)).toBe(b.id);
    await a.release();

    expect(disarm).toHaveBeenCalledTimes(1);
    expect(disarm).toHaveBeenCalledWith(expect.objectContaining({ readerId: 3, sessionId: b.id }));
    const next = await instance(clientB).start(user(1), { resourceId: 5, readerId: 3 });
    expect(armed.get(3)).toBe(next.id);
    expect(await onlySession()).toBe(next.id);
  });

  it('releases the reader of a losing start that was still arming it', async () => {
    const arming = createGate();
    const armNow = arm.getMockImplementation() as (request: object) => Promise<unknown>;
    arm.mockImplementationOnce(async (request: object) => {
      await arming.pass();
      return armNow(request);
    });
    const losing = instance(clientA).start(user(1), { resourceId: 5, readerId: 3 });
    await arming.reached;
    const winner = await instance(clientB).start(user(1), { resourceId: 5 });
    arming.open();

    await expect(losing).rejects.toBeInstanceOf(GoneException);
    expect(await onlySession()).toBe(winner.id);
    expect(armed.size).toBe(0);
    await expect(instance(clientB).start(user(1), { resourceId: 5, readerId: 3 })).resolves.toBeDefined();
  });

  it('does not touch sessions of another introducer or for another target', async () => {
    const service = instance(clientB);
    const others = [
      await service.start(user(2), { resourceId: 5 }),
      await service.start(user(1), { resourceId: 6 }),
      await service.start(user(1), { resourceGroupId: 5 }),
    ];
    const a = await startHeld(clientA);
    clockSkewMs = 1_000;
    await service.start(user(1), { resourceId: 5 });
    await a.release();

    await onlySession();
    expect(ended).toHaveLength(1);
    await expect(service.get(others[0].id, 2)).resolves.toBeDefined();
    await expect(service.get(others[1].id, 1)).resolves.toBeDefined();
    await expect(service.get(others[2].id, 1)).resolves.toBeDefined();
  });

  it('counts a session stored by a version without sequence numbers as the older one', async () => {
    clockSkewMs = HOUR_MS;
    const old = await instance(clientA).start(user(1), { resourceId: 5 });
    const key = `attraccess:mass-introduction:session:${old.id}`;
    const stored = JSON.parse((await clientA.get(key)) as string);
    delete stored.sequence;
    await clientA.set(key, JSON.stringify(stored), 'KEEPTTL');
    clockSkewMs = 0;

    const { id } = await instance(clientB).start(user(1), { resourceId: 5 });

    expect(await onlySession()).toBe(id);
  });
});
