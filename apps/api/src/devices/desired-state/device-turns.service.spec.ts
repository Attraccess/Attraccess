import { InMemoryTurnLock } from '../testing/desired-state-store.test-fixture';
import { DesiredStateLedger } from './desired-state-ledger.service';
import { DeviceTurnsService } from './device-turns.service';

const plug = { provider: 'fake', deviceId: 'plug' };
const failing = {
  tryTake: async () => {
    throw new Error('no database');
  },
};

describe('taking turns on a device', () => {
  it('lets a flow go on without the database, but no restore', async () => {
    const turns = new DeviceTurnsService(failing);
    const release = await turns.take(plug, 'main', 'set', 100);
    expect(release).not.toBeNull();
    await release?.();
    expect(await turns.take(plug, 'main', 'restore', 100)).toBeNull();
  });

  it('lets a flow pass a restore that has not begun', async () => {
    const turns = new DeviceTurnsService(new InMemoryTurnLock());
    const order: string[] = [];
    const first = await turns.take(plug, 'main', 'set', 1_000);
    const take = (kind: 'restore' | 'set') =>
      turns.take(plug, 'main', kind, 1_000).then(async (release) => {
        order.push(kind);
        await release?.();
      });
    const both = [take('restore'), take('set')];
    await first?.();
    await Promise.all(both);
    expect(order).toEqual(['set', 'restore']);
  });
});

describe('writing down what a flow set', () => {
  const action = {
    key: 'off',
    name: { en: 'Off', de: 'Aus' },
    timeoutSeconds: 1,
    confirms: true,
    sets: [{ state: 'on', value: false }],
  };
  const part = { key: 'main', name: action.name, states: [], events: [], actions: [action] };
  const scope = { attemptId: null, failsFlow: true, resourceId: null, opensDoor: false };
  const send = jest.fn(async () => ({ outcome: 'confirmed' as const }));
  beforeEach(() => send.mockClear());

  it('never keeps the flow from switching off: not when the database fails', async () => {
    const add = jest.fn().mockRejectedValue(new Error('no database'));
    const ledger = new DesiredStateLedger({ add } as never, new DeviceTurnsService(failing));
    await expect(ledger.inTurn(plug, part, action, {}, scope, send)).resolves.toEqual({ outcome: 'confirmed' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('nor when the turn never comes', async () => {
    const add = jest.fn().mockResolvedValue(undefined);
    const ledger = new DesiredStateLedger({ add } as never, { take: async () => null } as never);
    await ledger.inTurn(plug, part, action, {}, scope, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ action: 'off', delivered: true }));
  });
});
