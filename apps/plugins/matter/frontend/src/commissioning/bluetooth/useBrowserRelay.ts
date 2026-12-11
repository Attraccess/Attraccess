import { usePluginLiveUpdates } from '@attraccess/plugins-frontend-sdk';
import { useEffect, useRef } from 'react';
import { statusOf } from '../../matterApi';
import { relayAnswer, relayHeartbeat, relayReady, type RelayAnswer, type RelayDownstream } from './bluetoothApi';
import { fromBase64, toBase64 } from './matterServiceData';
import { GattFailure, WebBluetoothGatt } from './WebBluetoothGatt';
import type { MatterBluetoothDevice } from './webBluetoothTypes';

/** The backend ends the relay 10 s after the last heartbeat. */
export const RELAY_HEARTBEAT_MS = 5_000;
/** How long one upstream POST may take before it counts as failed (below the backend's 40 s request timeout). */
export const RELAY_POST_TIMEOUT_MS = 20_000;

/** A failure worth one more try: no response (network, timeout) or a server error. A refusal stays a refusal. */
const transient = (error: unknown) => {
  const status = statusOf(error);
  return status === null || status === 0 || status >= 500;
};

/**
 * This tab's half of the browser relay (ProgressStep): it carries the GATT bytes of the running Bluetooth session
 * between the chosen device and the sidecar. Requests arrive on the `ble-relay` live topic, one GATT operation each,
 * and are done in order; answers and indications go up in order. Leaving the page, a refresh or a logout stops the
 * heartbeats, and the session ends; it never resumes. An answer that cannot be delivered (results and failures after
 * one retry, indications at once) breaks the relay: a lost indication breaks BTP and a lost result would leave the sidecar waiting, so this tab releases the
 * device and stops sending, and the sidecar ends the session when the heartbeats stop.
 */
export function useBrowserRelay(relayId: string | null, device: MatterBluetoothDevice | null): void {
  const gatt = useRef<WebBluetoothGatt | null>(null);
  /** GATT operations, one after another in arrival order. */
  const work = useRef<Promise<void>>(Promise.resolve());
  /** Upstream POSTs, one after another, so the backend sees answers and indications in order. */
  const upstream = useRef<Promise<unknown>>(Promise.resolve());
  const ended = useRef(false);
  /** An answer could not be delivered: nothing more goes up, heartbeats included. */
  const broken = useRef(false);
  const enabled = relayId !== null && device !== null;

  const breakRelay = () => {
    broken.current = true;
    ended.current = true;
    gatt.current?.release();
  };

  const deliver = async (id: string, answer: RelayAnswer) => {
    const post = () => relayAnswer(id, answer, AbortSignal.timeout(RELAY_POST_TIMEOUT_MS));
    try {
      await post();
    } catch (error) {
      // An indication is never sent twice: the first POST may have arrived, and a copy would break the BTP sequence.
      // A repeated result or failure is harmless, since the backend has already settled that request.
      if (answer.type === 'indication' || !transient(error)) return breakRelay();
      try {
        await post();
      } catch {
        breakRelay();
      }
    }
  };

  const send = (answer: RelayAnswer) => {
    if (!relayId || broken.current) return;
    upstream.current = upstream.current.then(() => (broken.current ? undefined : deliver(relayId, answer)));
  };

  useEffect(() => {
    if (!relayId || !device) return;
    ended.current = false;
    broken.current = false;
    gatt.current = new WebBluetoothGatt(
      device,
      (segment) => send({ type: 'indication', value: toBase64(segment) }),
      (reason) => {
        if (!ended.current) send({ type: 'lost', reason });
      },
    );
    const heartbeat = setInterval(() => {
      if (!broken.current) void relayHeartbeat(relayId).catch(() => undefined);
    }, RELAY_HEARTBEAT_MS);
    return () => {
      clearInterval(heartbeat);
      if (!ended.current) send({ type: 'lost', reason: 'browser_gone' });
      ended.current = true;
      gatt.current?.release();
      gatt.current = null;
    };
    // `send` of this render reads the same relay id.
  }, [relayId, device]);

  const perform = async (message: Extract<RelayDownstream, { type: 'request' }>) => {
    const link = gatt.current;
    if (!link) return send({ type: 'failed', id: message.id, reason: 'browser_gone' });
    try {
      const { request } = message;
      if (request.op === 'connect') return send({ type: 'result', id: message.id, mtu: (await link.connect()).mtu });
      if (request.op === 'write') {
        await link.write(fromBase64(request.value));
        return send({ type: 'result', id: message.id });
      }
      if (request.op === 'read') return send({ type: 'result', id: message.id, value: toBase64(await link.read()) });
      ended.current = true;
      link.release();
      send({ type: 'result', id: message.id });
    } catch (error) {
      send({ type: 'failed', id: message.id, reason: error instanceof GattFailure ? error.reason : 'browser_failed' });
    }
  };

  usePluginLiveUpdates<RelayDownstream>({
    plugin: 'matter',
    topic: 'ble-relay',
    identifier: relayId ?? undefined,
    enabled,
    onUpdate: (message) => {
      if (!relayId) return;
      if (message.type === 'hello') void relayReady(relayId).catch(() => undefined);
      else if (message.type === 'release') {
        ended.current = true;
        gatt.current?.release();
      } else if (message.type === 'request') work.current = work.current.then(() => perform(message));
    },
    onUnavailable: () => {
      ended.current = true;
      gatt.current?.release();
    },
  });
}
