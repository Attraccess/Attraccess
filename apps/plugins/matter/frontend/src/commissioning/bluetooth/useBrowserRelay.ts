import { usePluginLiveUpdates } from '@attraccess/plugins-frontend-sdk';
import { useEffect, useRef } from 'react';
import { relayAnswer, relayHeartbeat, relayReady, type RelayAnswer, type RelayDownstream } from './bluetoothApi';
import { fromBase64, toBase64 } from './matterServiceData';
import { GattFailure, WebBluetoothGatt } from './WebBluetoothGatt';
import type { MatterBluetoothDevice } from './webBluetoothTypes';

/** The backend ends the relay 15 s after the last heartbeat. */
export const RELAY_HEARTBEAT_MS = 5_000;

/**
 * This tab's half of the browser relay (ProgressStep): it carries the GATT bytes of the running Bluetooth session
 * between the chosen device and the sidecar. Requests arrive on the `ble-relay` live topic, one GATT operation each,
 * and are done in order; answers and indications go up in order. Leaving the page, a refresh or a logout stops the
 * heartbeats, and the session ends; it never resumes.
 */
export function useBrowserRelay(relayId: string | null, device: MatterBluetoothDevice | null): void {
  const gatt = useRef<WebBluetoothGatt | null>(null);
  /** GATT operations, one after another in arrival order. */
  const work = useRef<Promise<void>>(Promise.resolve());
  /** Upstream POSTs, one after another, so the backend sees answers and indications in order. */
  const upstream = useRef<Promise<unknown>>(Promise.resolve());
  const ended = useRef(false);
  const enabled = relayId !== null && device !== null;

  const send = (answer: RelayAnswer) => {
    if (!relayId) return;
    upstream.current = upstream.current.then(() => relayAnswer(relayId, answer)).catch(() => undefined);
  };

  useEffect(() => {
    if (!relayId || !device) return;
    ended.current = false;
    gatt.current = new WebBluetoothGatt(
      device,
      (segment) => send({ type: 'indication', value: toBase64(segment) }),
      (reason) => {
        if (!ended.current) send({ type: 'lost', reason });
      },
    );
    const heartbeat = setInterval(() => void relayHeartbeat(relayId).catch(() => undefined), RELAY_HEARTBEAT_MS);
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
