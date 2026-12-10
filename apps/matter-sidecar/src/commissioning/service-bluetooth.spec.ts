import type { BleServerMessage, CommissioningSession } from '@attraccess/matter-contract';
import type { RemoteBle } from '../ble/remote-ble';
import { SocketGattCarrier } from '../ble/socket-carrier';
import type { FabricManager } from '../fabric/manager';
import { BluetoothCarriers } from './bluetooth';
import { CommissioningService } from './service';
import type { AttestationTrust } from './trust';

// A real class per name: matter.js errors are matched by class name along the prototype chain.
const errorOf = (name: string) => new { [name]: class extends Error {} }[name]('boom');

type CommissionOptions = { abort: AbortSignal };

/**
 * The service with a stand-in for matter.js: `commission` plays what matter.js does with the offered carrier. The
 * carrier is the real `SocketGattCarrier`; the test answers its requests as the plugin would.
 */
function setup(commission: (options: CommissionOptions) => Promise<never>) {
  const ble = {
    offer: () => () => undefined,
    closeChannels: async () => undefined,
  } as unknown as RemoteBle;
  const carriers = new BluetoothCarriers(ble, 60_000);
  const manager = {
    status: () => ({ state: 'initialized', fabricId: '1', rootCertFingerprint: 'x' }),
    beginExclusive: <T>(work: () => Promise<T>) => work(),
    controller: { serverNode: { env: { set: () => undefined, delete: () => undefined }, peers: { commission } } },
  } as unknown as FabricManager;
  const trust = { service: async () => ({}) } as unknown as AttestationTrust;
  const service = new CommissioningService({
    manager,
    trust,
    logger: () => undefined,
    allowAttestationOverride: false,
    publish: () => undefined,
    bluetooth: carriers,
  });
  const sent: BleServerMessage[] = [];
  const carrier = new SocketGattCarrier((message) => sent.push(message));
  const session = service.start({
    setupCode: '34970112332',
    bluetooth: { carrier: 'reader', device: {}, wifi: { ssid: 'Lab', passphrase: 'correct horse' } },
  });
  /** Attaches the carrier as soon as the session waits for it. */
  const attach = async () => {
    for (let tries = 0; tries < 200; tries++) {
      try {
        carriers.attachCarrier(session.sessionId, carrier, () => undefined);
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }
    throw new Error('the session never waited for a carrier');
  };
  const finished = async (): Promise<CommissioningSession> => {
    for (let tries = 0; tries < 400; tries++) {
      const view = service.get(session.sessionId);
      if (view.state === 'failed' || view.state === 'succeeded') return view;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('the session never finished');
  };
  const lastId = () => (sent[sent.length - 1] as { id: number }).id;
  return { carrier, sent, attach, finished, lastId };
}

/** What matter.js does when nothing ends the attempt: it waits for discovery and PASE until its own timeout. */
const untilAbortedOrDiscoveryTimeout = ({ abort }: CommissionOptions) =>
  new Promise<never>((_resolve, reject) => {
    if (abort.aborted) return reject(errorOf('AbortedError'));
    abort.addEventListener('abort', () => reject(errorOf('AbortedError')), { once: true });
    setTimeout(() => reject(errorOf('DiscoveryError')), 300).unref();
  });

describe('CommissioningService over Bluetooth', () => {
  it('ends at once on a carrier lost between its attach and the session taking it', async () => {
    const commission = jest.fn(untilAbortedOrDiscoveryTimeout);
    const { carrier, attach, finished } = setup(commission);
    // The loss arrives before the session's continuation registers its listener.
    carrier.lose('reader_offline');
    await attach();
    const view = await finished();
    expect(view.failure).toEqual({ code: 'carrier_unavailable', carrierReason: 'reader_offline' });
    expect(commission).not.toHaveBeenCalled();
  });

  it('classifies a channel matter.js closed itself by its own error, not as a lost link', async () => {
    const { carrier, sent, attach, finished, lastId } = setup(async () => {
      // matter.js connects the offered carrier, then a PASE exchange gets no answer: it closes the channel itself.
      const connected = carrier.connect();
      carrier.handle({ type: 'connected', id: lastId(), mtu: 247 });
      await connected;
      const disconnected = carrier.disconnect();
      // The plugin reports the link down after the disconnect it was asked for, and its socket closes.
      carrier.handle({ type: 'lost', reason: 'disconnected' });
      carrier.lose('carrier_error');
      await disconnected;
      throw errorOf('PairRetransmissionLimitReachedError');
    });
    await attach();
    const view = await finished();
    expect(sent.filter((message) => message.type === 'request').map((message) => message.request.op)).toEqual([
      'connect',
      'disconnect',
    ]);
    expect(view.failure).toEqual({ code: 'pase_failed' });
  });

  it('still ends at once on a loss the carrier reports on its own', async () => {
    const { carrier, attach, finished, lastId } = setup(async (options) => {
      const connected = carrier.connect();
      carrier.handle({ type: 'connected', id: lastId(), mtu: 247 });
      await connected;
      carrier.handle({ type: 'lost', reason: 'out_of_range' });
      return untilAbortedOrDiscoveryTimeout(options);
    });
    await attach();
    const view = await finished();
    expect(view.failure).toEqual({ code: 'carrier_unavailable', carrierReason: 'out_of_range' });
  });
});
