import type {
  DeviceAction,
  DeviceAttention,
  DeviceDescription,
  DeviceHealth,
  DeviceOption,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { outputBehavior, supportsOutputAction } from '../../channel-behavior';
import { digitalTerminalsFor } from '../configuration/digital';
import type { WagoConfigurationSnapshot } from '../configuration/model';
import type { WagoConfigurationRevisionRow, WagoControllerRow } from '../storage';
import { unitSymbol } from './measurement-unit';

type Channel = WagoConfigurationSnapshot['logicalChannels'][number];

export const FAULT_EVENT = 'fault';
/** The plugin gives up on an acknowledgement after this time. */
export const ACKNOWLEDGEMENT_TIMEOUT_SECONDS = 30;

const text = (en: string, de: string): DeviceText => ({ en, de });

const ON_OFF: readonly DeviceOption[] = [
  { value: 'true', name: text('On', 'Ein') },
  { value: 'false', name: text('Off', 'Aus') },
];

/** The device page of Attraccess; its Settings tab holds the controller's details and its Configuration tab the panel. */
export const controllerPath = (controllerId: number): string => `/devices/wago/${controllerId}`;

function statesOf(channel: Channel): DeviceState[] {
  const states: DeviceState[] = [];
  if (channel.capabilities.includes('output'))
    states.push({ key: 'output', name: text('Output', 'Ausgang'), type: 'boolean', options: ON_OFF });
  // A channel that measures is read as a number; the controller reports no on/off value for it.
  else if (channel.capabilities.includes('input') && !channel.capabilities.includes('measurement'))
    states.push({ key: 'input', name: text('Input', 'Eingang'), type: 'boolean', options: ON_OFF });
  if (channel.capabilities.includes('measurement')) {
    const cumulative = channel.measurement?.kind === 'cumulative';
    states.push({
      key: 'measurement',
      name: cumulative ? text('Counter reading', 'Zählerstand') : text('Measured value', 'Messwert'),
      type: 'number',
      unit: unitSymbol(channel.measurement?.unit),
      // Configured in the measurement's own unit, never in the thousandths the controller sends.
      ...(channel.range ? { min: channel.range.minimum, max: channel.range.maximum } : {}),
      ...(cumulative ? { cumulative } : {}),
    });
  }
  return states;
}

function actionsOf(channel: Channel): DeviceAction[] {
  if (channel.enabled === false) return [];
  const behavior = outputBehavior(channel);
  // The controller's own answer always comes first; Attraccess waits slightly longer than the plugin.
  const acknowledged = { timeoutSeconds: ACKNOWLEDGEMENT_TIMEOUT_SECONDS + 5, confirms: true };
  if (behavior === 'switched')
    return [
      {
        key: 'set',
        name: text('Turn on / turn off', 'Ein-/ausschalten'),
        arguments: [{ key: 'value', name: text('Output on', 'Ausgang ein'), type: 'boolean', required: true }],
        sets: [{ state: 'output', argument: 'value' }],
        ...acknowledged,
      },
    ];
  if (behavior !== 'pulsed' || !supportsOutputAction(channel, 'pulse')) return [];
  const duration = `${channel.pulse?.durationMs} ms`;
  return [
    { key: 'pulse', name: text(`Trigger pulse (${duration})`, `Impuls auslösen (${duration})`), ...acknowledged },
  ];
}

/** The channel's name with the meter or the terminal, as printed on the controller's model, it belongs to. */
function nameOf(
  channel: Channel,
  snapshot: WagoConfigurationSnapshot,
  names: Record<string, unknown>,
  model: string | null | undefined,
): DeviceText {
  const point = snapshot.physicalPoints?.find((item) => item.id === channel.physicalPointId);
  let name = typeof names[channel.id] === 'string' ? (names[channel.id] as string) : channel.id;
  const origin = point?.modbus
    ? snapshot.modbus?.devices.find((device) => device.id === point.modbus?.deviceId)?.name
    : point?.hardwareProfile === '751-9301' &&
      digitalTerminalsFor(model).find((terminal) => terminal.channel === point.channel)?.label;
  if (origin && !name.includes(origin)) name += ` · ${origin}`;
  return channel.enabled === false ? text(`${name} (disabled)`, `${name} (deaktiviert)`) : text(name, name);
}

/** The names given in the visual editor; configurations from before it have none. */
function namesOf(revision: WagoConfigurationRevisionRow): Record<string, unknown> {
  try {
    const names = JSON.parse(revision.presetProvenance ?? 'null')?.editor?.names;
    return names && typeof names === 'object' && !Array.isArray(names) ? names : {};
  } catch {
    return {};
  }
}

/** The Logical Channels of the applied configuration; `model` is the controller's CC100 variant. */
export function partsOf(revision: WagoConfigurationRevisionRow | null, model?: string | null): DevicePart[] {
  if (!revision) return [];
  const snapshot = JSON.parse(revision.snapshot) as WagoConfigurationSnapshot;
  const names = namesOf(revision);
  return snapshot.logicalChannels.map((channel) => ({
    key: channel.id,
    name: nameOf(channel, snapshot, names, model),
    states: statesOf(channel),
    events: [{ key: FAULT_EVENT, name: text('Fault reported', 'Störung gemeldet') }],
    actions: actionsOf(channel),
  }));
}

export const controllerName = ({ name, hardwareId }: Pick<WagoControllerRow, 'name' | 'hardwareId'>): string =>
  name || hardwareId;

export function describeController(
  controller: WagoControllerRow,
  revision: WagoConfigurationRevisionRow | null,
  health: DeviceHealth,
  attention: readonly DeviceAttention[],
): DeviceDescription {
  return {
    id: String(controller.id),
    name: controllerName(controller),
    parts: partsOf(revision, controller.controllerModel),
    health,
    attention,
  };
}
