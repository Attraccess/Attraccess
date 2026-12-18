import type { WagoConfigurationSnapshot } from './model';
import { CC100_DIGITAL_TERMINALS, cc100VariantOf } from '../../shared/cc100-variants';

/**
 * Confirmed ATT-1056 editor mapping for the existing version 1 snapshot. Point `hardwareProfile: '751-9301'` names
 * this DIN/DOUT register set, which the 751-9301, 751-9401 and 751-9403 share (`shared/cc100-variants.ts`).
 */
export const DIGITAL_TERMINALS = CC100_DIGITAL_TERMINALS.map((terminal) => ({
  channel: terminal.channel,
  label: terminal.name,
  direction: terminal.kind === 'digital-output' ? ('output' as const) : ('input' as const),
}));

/**
 * The configurable digital terminals of a controller's variant (the legacy 751-9301 set when it is unknown), labelled as
 * printed on that variant: the 751-9402's DO1..DO4 are its X5 DIO1..DIO4.
 */
export function digitalTerminalsFor(model: string | null | undefined) {
  const labels = new Map(cc100VariantOf(model).terminals.map((terminal) => [terminal.channel, terminal.name]));
  return DIGITAL_TERMINALS.filter((terminal) => labels.has(terminal.channel)).map((terminal) => ({
    ...terminal,
    label: labels.get(terminal.channel) ?? terminal.label,
  }));
}

export function availableDigitalTerminals(
  snapshot: WagoConfigurationSnapshot,
  direction: 'input' | 'output',
  pointId?: string,
) {
  return DIGITAL_TERMINALS.filter(
    (terminal) =>
      terminal.direction === direction &&
      !snapshot.physicalPoints.some(
        (point) => point.id !== pointId && point.hardwareProfile === '751-9301' && point.channel === terminal.channel,
      ),
  );
}

export function isEditableDigitalChannel(
  snapshot: WagoConfigurationSnapshot,
  channel: WagoConfigurationSnapshot['logicalChannels'][number],
) {
  const point = snapshot.physicalPoints.find((item) => item.id === channel.physicalPointId);
  return point?.hardwareProfile === '751-9301' && !channel.capabilities.includes('measurement');
}

/** The terminal name of a configuration-v1 channel as printed on the controller's variant (751-9301 when unknown). */
export function digitalTerminalLabel(channel: number, model?: string | null) {
  return digitalTerminalsFor(model).find((terminal) => terminal.channel === channel)?.label ?? 'Unsupported terminal';
}
