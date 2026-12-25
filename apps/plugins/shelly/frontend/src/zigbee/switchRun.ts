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
  /** Everybody who joined while pairing was open, recognised or not. */
  onJoined(devices: JoinedDevice[]): void;
  /** How long the network stays open for new devices. */
  onRemaining(seconds: number): void;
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

/** Whether Zigbee2MQTT has read the device: only then can it be linked, named and take over flows. */
async function isRead(api: ZigbeeApi, deviceId: string): Promise<boolean> {
  // Not listed yet.
  const device = await api.device('zigbee2mqtt', deviceId).catch(() => null);
  if (!device) return false;
  if (device.attention?.some(({ key }) => key === 'interview_failed')) throw new SwitchError('interview_failed');
  return device.parts.some((part) => part.states.length > 0 || part.actions.length > 0);
}

/**
 * The device under the address derived from the Shelly's. Zigbee2MQTT lists it as soon as it joins, so it counts only
 * once its interview succeeded. `mine` is how it joined now; without it, it may be paired from an earlier try.
 */
async function hasOwn(api: ZigbeeApi, address: string, mine: JoinedDevice | undefined): Promise<boolean> {
  if (mine?.status === 'failed') throw new SwitchError('interview_failed');
  if (mine) return mine.status === 'ready' && isRead(api, address);
  const known = await api.devices();
  return known.some((device) => device.provider === 'zigbee2mqtt' && device.id === address) && isRead(api, address);
}

/** Which of the other devices that joined is the Shelly: by its IP address, or because the person says so. */
async function recognised(input: SwitchInput, state: ZigbeeState, others: JoinedDevice[]): Promise<string | null> {
  for (const { deviceId } of others) {
    const details = await input.api.device('zigbee2mqtt', deviceId).catch(() => null);
    const address = details?.parts.flatMap((part) => part.states).find((entry) => entry.key === 'ip_address');
    if (address?.reading?.value === state.ipAddress) return deviceId;
  }
  const chosen = input.chosen();
  const picked = others.some((device) => device.deviceId === chosen);
  return chosen && picked && (await isRead(input.api, chosen)) ? chosen : null;
}

const isBeingRead = ({ status }: JoinedDevice) => status === 'joined' || status === 'interviewing';

async function join(input: SwitchInput, state: ZigbeeState, since: number): Promise<string> {
  const { api, bridgeId } = input;
  let joinedItself = false;
  for (let tries = 0; tries < JOIN_TRIES && !input.cancelled(); tries++) {
    const pairing = await api.pairing(bridgeId, since);
    input.onJoined(pairing.devices);
    input.onRemaining(pairing.remainingSeconds);
    const mine = pairing.devices.find((device) => device.deviceId === state.address);
    joinedItself ||= Boolean(mine);
    if (await hasOwn(api, state.address, mine)) return state.address;

    const others = pairing.devices.filter((device) => device.status === 'ready' && device.deviceId !== state.address);
    const found = await recognised(input, state, others);
    if (found) return found;
    input.onCandidates(others);
    if (!pairing.open && others.length === 0 && !pairing.devices.some(isBeingRead)) break;
    await input.wait(POLL_MS);
  }
  throw new SwitchError(joinedItself ? 'interview_failed' : 'not_joined');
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

/** The radio, the Zigbee device and the link, without the flows: for a Zigbee device that cannot take part any more. */
export async function leaveZigbee(api: ZigbeeApi, hardwareId: string, deviceId: string): Promise<void> {
  await api.disable(hardwareId);
  // Gone already, or Zigbee2MQTT is away: the Shelly is back either way.
  await api.remove('zigbee2mqtt', deviceId).catch(() => undefined);
  await api.unlink(hardwareId);
}

/** Leaves Zigbee: flows back first, while both devices are known, then the rest. */
export async function backToWifi(api: ZigbeeApi, hardwareId: string, deviceId: string): Promise<ReplacementReport> {
  const report = await api.replace('zigbee2mqtt', deviceId, { provider: 'shelly', deviceId: hardwareId });
  await leaveZigbee(api, hardwareId, deviceId);
  return report;
}
