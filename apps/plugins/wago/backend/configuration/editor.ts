import {
  validateSnapshot,
  WAGO_PRESETS,
  type WagoConfigurationSnapshot,
  type WagoPresetApplication,
  type ConfigurationValidationError,
} from './model';
// Every supported CC100 variant has these channels (pinned by digital-variants.spec.ts); only their printed labels differ.
import { digitalTerminalsFor } from './digital';
import { configurationLimitErrors } from '../../shared/configuration-limits';

/** Editor-only metadata, stored alongside provenance; never sent to a controller. */
export interface ConfigurationEditorMetadata {
  names: Record<string, string>;
  presets: WagoPresetApplication[];
}

export function editorMetadata(value: unknown): ConfigurationEditorMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('editor metadata must be an object');
  const { names, presets } = value as ConfigurationEditorMetadata;
  if (
    !names ||
    typeof names !== 'object' ||
    Array.isArray(names) ||
    !Object.values(names).every((name) => typeof name === 'string' && name.trim().length > 0 && name.length <= 120)
  )
    throw new Error('channel names must contain 1–120 characters');
  if (
    !Array.isArray(presets) ||
    !presets.every(
      (preset) =>
        preset &&
        WAGO_PRESETS.some((item) => item.id === preset.presetId) &&
        typeof preset.channelId === 'string' &&
        typeof preset.physicalPointId === 'string',
    )
  )
    throw new Error('preset provenance must contain valid preset applications');
  return { names, presets };
}

/**
 * Editor validation before publishing: the configuration limits first, then the detailed model checks. Messages name the
 * terminals as printed on the controller's `model` (the 751-9402's outputs are DIO1–DIO4); unknown models read as 751-9301.
 */
export function validateEditorSnapshot(snapshot: unknown, model?: string | null): ConfigurationValidationError[] {
  // The same limits the runtime enforces on a new revision or rollback; checked first so an
  // oversized document is never walked by the detailed validation.
  const limits = configurationLimitErrors(snapshot, '$');
  return limits.length ? limits : validateEditorModel(snapshot, model);
}

/**
 * Additional editor safeguards on the model itself, without the configuration limits; the version 1
 * wire model remains unchanged. Only call this directly on input already known to be within the limits.
 */
export function validateEditorModel(snapshot: unknown, model?: string | null): ConfigurationValidationError[] {
  const errors = validateSnapshot(snapshot);
  if (errors.length) return errors;
  const digitalTerminals = digitalTerminalsFor(model);
  const value = snapshot as WagoConfigurationSnapshot;
  const terminals = new Set<number>();
  const assignedPoints = new Set<string>();
  value.physicalPoints.forEach((point, index) => {
    if (point.hardwareProfile !== '751-9301') return;
    if (!digitalTerminals.some((terminal) => terminal.channel === point.channel))
      errors.push({
        path: `physicalPoints[${index}].channel`,
        code: 'unsupported_terminal',
        message: `select ${terminalRange(digitalTerminals, 'output')} or ${terminalRange(digitalTerminals, 'input')}`,
      });
    if (terminals.has(point.channel))
      errors.push({
        path: `physicalPoints[${index}].channel`,
        code: 'duplicate_terminal',
        message: 'each digital terminal can have only one physical assignment',
      });
    terminals.add(point.channel);
  });
  value.logicalChannels.forEach((channel, index) => {
    const path = `logicalChannels[${index}]`;
    const point = value.physicalPoints.find((point) => point.id === channel.physicalPointId);
    if (point?.hardwareProfile === '751-9301') {
      const terminal = digitalTerminals.find((terminal) => terminal.channel === point.channel);
      if (
        terminal &&
        (!channel.capabilities.includes(terminal.direction) ||
          channel.capabilities.includes(terminal.direction === 'input' ? 'output' : 'input'))
      )
        errors.push({
          path: `${path}.physicalPointId`,
          code: 'direction_mismatch',
          message: `${terminal.label} requires an ${terminal.direction} channel`,
        });
      if (assignedPoints.has(point.id))
        errors.push({
          path: `${path}.physicalPointId`,
          code: 'duplicate_assignment',
          message: 'each digital terminal can be assigned to only one logical channel',
        });
      assignedPoints.add(point.id);
    }
    for (const capability of ['pulse', 'guard', 'feedback'] as const) {
      if (channel.capabilities.includes(capability) && !channel[capability])
        errors.push({
          path: `${path}.${capability}`,
          code: 'required_field',
          message: `configure ${capability} settings for this capability`,
        });
    }
    if (channel.guard) {
      const input = value.logicalChannels.find((item) => item.id === channel.guard?.channelId);
      if (!input || input.id === channel.id || !input.capabilities.includes('input'))
        errors.push({
          path: `${path}.guard.channelId`,
          code: 'invalid_guard_channel',
          message: 'guard must reference a distinct input channel',
        });
    }
  });
  return errors;
}

/** `DO1–DO4`: the first and last label of the terminals in one direction. */
function terminalRange(
  terminals: readonly { label: string; direction: 'input' | 'output' }[],
  direction: 'input' | 'output',
) {
  const labels = terminals.filter((terminal) => terminal.direction === direction).map((terminal) => terminal.label);
  return `${labels[0]}–${labels[labels.length - 1]}`;
}
