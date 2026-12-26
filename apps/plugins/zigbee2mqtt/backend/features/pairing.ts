// Pairing, as Zigbee2MQTT reports it: whether the network is open comes from `bridge/info`, who joined from
// `bridge/event`. Every instance hears both, so any of them can answer.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import type { BridgeConnection } from '../bridge/connection';
import { entryOf } from '../bridge/inventory';
import type { JoinStatus } from '../bridge/model';
import { abilitiesOf } from '../provider/models';
import { asBadRequest } from '../refusals';
import { uniqueName } from '../z2m/topics';

/** The longest a Zigbee network may stay open for new devices. */
const PAIRING_SECONDS = 254;

interface PairingDevice {
  deviceId: string;
  name: string;
  status: JoinStatus;
  /** When it last joined, in milliseconds since 1970: one that joins again is new. */
  joinedAt: number;
  manufacturer: string | null;
  model: string | null;
  description: string | null;
  /** What it can do, as far as Zigbee2MQTT knows by now: a few names for a person to recognize it by. */
  abilities: DeviceText[];
  /** A name no other device has, to start the name field with. */
  suggestedName: string;
}

export interface PairingState {
  open: boolean;
  remainingSeconds: number;
  /** From when `devices` are listed: as asked for, otherwise since the window was opened. */
  since: number;
  /** Who joined since then. */
  devices: PairingDevice[];
}

export function pairingState(connection: BridgeConnection, since?: number, now = Date.now()): PairingState {
  const end = connection.online ? connection.inventory?.info?.permitJoinEnd : null;
  const remainingSeconds = end ? Math.min(PAIRING_SECONDS, Math.max(0, Math.ceil((end - now) / 1000))) : 0;
  const from = since ?? connection.windowOpenedAt ?? 0;
  const listed = connection.inventory?.devices ?? [];
  const taken = new Set<string>(listed.map((device) => device.name));
  const devices = connection.joins
    .all()
    .filter((join) => join.at >= from)
    .sort((a, b) => a.at - b.at)
    .map((join): PairingDevice => {
      const device = entryOf(connection.inventory, join.ieee)?.device;
      const definition = device?.definition;
      const name = device?.name ?? join.name;
      // A device that joined again keeps the name a person gave it.
      const named = name !== join.ieee;
      const others = new Set([...taken].filter((other) => other !== name));
      const suggestedName = named
        ? name
        : uniqueName([definition?.vendor, definition?.model].filter(Boolean).join(' ') || 'Zigbee device', others);
      taken.add(suggestedName);
      return {
        deviceId: join.ieee,
        name,
        status: join.status,
        joinedAt: join.at,
        manufacturer: definition?.vendor ?? device?.manufacturer ?? null,
        model: definition?.model ?? device?.modelId ?? null,
        description: definition?.description ?? null,
        abilities: device ? abilitiesOf(device) : [],
        suggestedName,
      };
    });
  return { open: remainingSeconds > 0, remainingSeconds, since: from, devices };
}

export async function openPairing(connection: BridgeConnection): Promise<void> {
  await connection.request('permit_join', { time: PAIRING_SECONDS }).catch(asBadRequest);
}

export async function closePairing(connection: BridgeConnection): Promise<void> {
  await connection.request('permit_join', { time: 0 }).catch(asBadRequest);
}
