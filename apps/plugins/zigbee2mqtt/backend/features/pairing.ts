// Pairing, as Zigbee2MQTT reports it: whether the network is open comes from `bridge/info`, who joined from
// `bridge/event`. Every instance hears both, so any of them can answer.
import { BadRequestException } from '@nestjs/common';
import type { BridgeConnection } from '../bridge/connection';
import type { JoinStatus } from '../bridge/model';
import { uniqueName } from '../z2m/topics';

/** The longest a Zigbee network may stay open for new devices. */
export const PAIRING_SECONDS = 254;

export interface PairingDevice {
  deviceId: string;
  name: string;
  status: JoinStatus;
  manufacturer: string | null;
  model: string | null;
  description: string | null;
  /** A name no other device has, to start the name field with. */
  suggestedName: string;
}

export interface PairingState {
  open: boolean;
  remainingSeconds: number;
  /** Who joined since this time, or since the window was opened. */
  devices: PairingDevice[];
}

export function pairingState(connection: BridgeConnection, since: number, now = Date.now()): PairingState {
  const end = connection.online ? connection.inventory?.info?.permitJoinEnd : null;
  const remainingSeconds = end ? Math.min(PAIRING_SECONDS, Math.max(0, Math.ceil((end - now) / 1000))) : 0;
  const listed = connection.inventory?.devices ?? [];
  const taken = new Set<string>(listed.map((device) => device.name));
  const devices = [...connection.joins.values()]
    .filter((join) => join.at >= since)
    .sort((a, b) => a.at - b.at)
    .map((join): PairingDevice => {
      const device = listed.find((candidate) => candidate.ieee === join.ieee);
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
        manufacturer: definition?.vendor ?? device?.manufacturer ?? null,
        model: definition?.model ?? device?.modelId ?? null,
        description: definition?.description ?? null,
        suggestedName,
      };
    });
  return { open: remainingSeconds > 0, remainingSeconds, devices };
}

export async function openPairing(connection: BridgeConnection): Promise<void> {
  await connection.request('permit_join', { time: PAIRING_SECONDS }).catch(asBadRequest);
}

export async function closePairing(connection: BridgeConnection): Promise<void> {
  await connection.request('permit_join', { time: 0 }).catch(asBadRequest);
}

/** What Zigbee2MQTT says is shown to the person. */
export function asBadRequest(error: unknown): never {
  throw new BadRequestException(error instanceof Error ? error.message : String(error));
}
