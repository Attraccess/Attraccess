import { EventEmitter2 } from '@nestjs/event-emitter';
import type { ClusterService } from '../cluster/cluster.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../settings/constants';
import { LICENSE_KEY_CHANGED_MESSAGE, LicenseKeyChangeRelay } from './license-key-change-relay';

/** Two API nodes on one bus: a broadcast reaches every node but the sender. */
function twoNodes() {
  const handlers = new Map<string, (payload: unknown) => void>();
  const node = (id: string) => {
    const events = new EventEmitter2();
    const settings = { forgetCachedLicenseKeys: jest.fn() };
    const broadcast = jest.fn(async (type: string, payload: unknown) => {
      for (const [other, handler] of handlers)
        if (other !== `${id}:${type}` && other.endsWith(`:${type}`)) handler(payload);
    });
    const cluster = {
      enabled: true,
      bus: {
        on: (type: string, handler: (payload: unknown) => void) => handlers.set(`${id}:${type}`, handler),
        broadcast,
      },
    } as unknown as ClusterService;
    const relay = new LicenseKeyChangeRelay(events, settings as never, cluster);
    relay.onModuleInit();
    // Nest binds @OnEvent like this.
    events.on(LICENSE_KEY_CHANGED_EVENT, (origin) => relay.onLicenseKeyChanged(origin));
    const seen = jest.fn();
    events.on(LICENSE_KEY_CHANGED_EVENT, seen);
    return { events, settings, broadcast, seen };
  };
  return [node('a'), node('b')] as const;
}

describe('LicenseKeyChangeRelay', () => {
  it('tells the other nodes about keys stored here; they drop their cached keys and emit it once', () => {
    const [a, b] = twoNodes();
    a.events.emit(LICENSE_KEY_CHANGED_EVENT);
    expect(a.broadcast).toHaveBeenCalledWith(LICENSE_KEY_CHANGED_MESSAGE, {});
    expect(b.settings.forgetCachedLicenseKeys).toHaveBeenCalledTimes(1);
    expect(b.seen).toHaveBeenCalledTimes(1);
    expect(b.seen).toHaveBeenCalledWith('remote');
    // Never back again.
    expect(b.broadcast).not.toHaveBeenCalled();
    expect(a.seen).toHaveBeenCalledTimes(1);
  });

  it('does not pass on an expiry, which every node notices itself', () => {
    const [a, b] = twoNodes();
    a.events.emit(LICENSE_KEY_CHANGED_EVENT, 'expired');
    expect(a.broadcast).not.toHaveBeenCalled();
    expect(b.seen).not.toHaveBeenCalled();
  });

  it('does nothing without a cluster', () => {
    const events = new EventEmitter2();
    const relay = new LicenseKeyChangeRelay(events, { forgetCachedLicenseKeys: jest.fn() } as never);
    relay.onModuleInit();
    expect(() => relay.onLicenseKeyChanged()).not.toThrow();
  });
});
