// The steps of "Switch to Zigbee". Nothing is linked before the Zigbee device is known to be this Shelly, so a failed
// step or a closed page leaves nothing half done; pairing is always closed again.
import type { JoinedDevice, ReplacementReport, ZigbeeApi, ZigbeeState } from './api';
import { partsFor } from './parts';

export type SwitchStep = 'pairing' | 'enabling' | 'joining' | 'linking' | 'converting';

export class SwitchError extends Error {
  constructor(readonly code: 'not_back' | 'not_joined' | 'interview_failed') {
    super(code);
  }
}

export interface SwitchInput {
  api: ZigbeeApi;
  hardwareId: string;
  bridgeId: number;
  onStep(step: SwitchStep): void;
  /** Devices that joined and cannot be told apart for certain: the person picks the Shelly, or none yet. */
  onCandidates(devices: JoinedDevice[]): void;
  /** What the person picked. */
  chosen(): string | null;
  cancelled(): boolean;
  wait(ms: number): Promise<void>;
}

export interface SwitchResult {
  deviceId: string;
  report: ReplacementReport;
  /** Whether the Shelly still answers over Wi-Fi, which flows that could not be changed need. */
  reachable: boolean;
}

const POLL_MS = 2_000;
const RESTART_TRIES = 45;
/** The longest a pairing window stays open. */
const JOIN_TRIES = 127;

async function restart(input: SwitchInput, state: ZigbeeState): Promise<void> {
  const { api, hardwareId } = input;
  if (!state.enabled) await api.enable(hardwareId);
  for (let tries = 0; tries < RESTART_TRIES && !input.cancelled(); tries++) {
    await input.wait(POLL_MS);
    const now = await api.state(hardwareId);
    if (now.reachable && now.enabled) {
      if (now.networkState !== 'joined') await api.steer(hardwareId);
      return;
    }
  }
  throw new SwitchError('not_back');
}

async function join(input: SwitchInput, state: ZigbeeState, since: number): Promise<string> {
  const { api, bridgeId } = input;
  for (let tries = 0; tries < JOIN_TRIES && !input.cancelled(); tries++) {
    // Paired before, for example when an earlier try stopped after joining.
    const known = await api.devices();
    if (known.some((device) => device.provider === 'zigbee2mqtt' && device.id === state.address)) return state.address;

    const pairing = await api.pairing(bridgeId, since);
    if (pairing.devices.some((device) => device.deviceId === state.address && device.status === 'failed')) {
      throw new SwitchError('interview_failed');
    }
    const ready = pairing.devices.filter((device) => device.status === 'ready');
    for (const candidate of ready) {
      if (candidate.deviceId === state.address) return candidate.deviceId;
      const details = await api.device('zigbee2mqtt', candidate.deviceId);
      const address = details.parts.flatMap((part) => part.states).find((entry) => entry.key === 'ip_address');
      if (address?.reading?.value === state.ipAddress) return candidate.deviceId;
    }
    const chosen = input.chosen();
    if (chosen && ready.some((device) => device.deviceId === chosen)) return chosen;
    input.onCandidates(ready);
    if (!pairing.open && ready.length === 0) throw new SwitchError('not_joined');
    await input.wait(POLL_MS);
  }
  throw new SwitchError('not_joined');
}

/** Null when cancelled. */
export async function switchToZigbee(input: SwitchInput): Promise<SwitchResult | null> {
  const { api, hardwareId, bridgeId } = input;
  const state = await api.state(hardwareId);
  input.onStep('pairing');
  const { since } = await api.startPairing(bridgeId);
  try {
    input.onStep('enabling');
    await restart(input, state);
    input.onStep('joining');
    const deviceId = await join(input, state, since);
    if (input.cancelled()) return null;

    input.onStep('linking');
    const [shelly, zigbee] = await Promise.all([api.device('shelly', hardwareId), api.device('zigbee2mqtt', deviceId)]);
    // A name Zigbee2MQTT refuses, such as one already taken, can be changed on the device page later.
    await api.rename('zigbee2mqtt', deviceId, state.name).catch(() => undefined);
    await api.link(hardwareId, { deviceId, parts: partsFor(shelly.parts, zigbee.parts) });

    input.onStep('converting');
    const report = await api.replace('shelly', hardwareId);
    return { deviceId, report, reachable: (await api.state(hardwareId)).reachable };
  } finally {
    await api.stopPairing(bridgeId).catch(() => undefined);
  }
}

/** Leaves Zigbee: flows back first, while both devices are known, then the radio, the Zigbee device and the link. */
export async function backToWifi(api: ZigbeeApi, hardwareId: string, deviceId: string): Promise<ReplacementReport> {
  const report = await api.replace('zigbee2mqtt', deviceId, { provider: 'shelly', deviceId: hardwareId });
  await api.disable(hardwareId);
  // Gone already, or Zigbee2MQTT is away: the Shelly is back either way.
  await api.remove('zigbee2mqtt', deviceId).catch(() => undefined);
  await api.unlink(hardwareId);
  return report;
}
