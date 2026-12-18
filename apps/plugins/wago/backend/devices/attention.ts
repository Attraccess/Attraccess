import type { DeviceAttention, DevicePart, DeviceText } from '@attraccess/plugins-backend-sdk';
import type { WagoDiagnostics } from '../../diagnostics-types';
import { controllerPath } from './description';

type Reference = WagoDiagnostics['references'][number];

const FAULTS: Record<string, DeviceText> = {
  measurement_read_failed: {
    en: 'the measured value could not be read',
    de: 'der Messwert konnte nicht gelesen werden',
  },
  device_write_failed: { en: 'the output could not be written', de: 'der Ausgang konnte nicht geschrieben werden' },
  feedback_mismatch: {
    en: 'the feedback input did not match the output in time',
    de: 'der Rückmeldeeingang passte nicht rechtzeitig zum Ausgang',
  },
  feedback_read_failed: {
    en: 'the feedback input could not be read',
    de: 'der Rückmeldeeingang konnte nicht gelesen werden',
  },
  modbus_read_failed: { en: 'the Modbus device did not answer', de: 'das Modbus-Gerät hat nicht geantwortet' },
  modbus_rtu_quarantined: { en: 'the Modbus bus is paused', de: 'der Modbus-Bus ist angehalten' },
  digital_read_failed: {
    en: 'the digital input could not be read',
    de: 'der Digitaleingang konnte nicht gelesen werden',
  },
};

const MAX_NAMED_FLOWS = 5;

/** The flows of the references, each once, by name where it has one. */
function flowsOf(references: readonly Reference[]): string[] {
  const flows = new Map(
    references.map(({ flowId, resourceId, flowName }) => [
      `${resourceId}:${flowId}`,
      flowName ? `"${flowName}"` : `#${flowId ?? resourceId}`,
    ]),
  );
  return [...flows.values()];
}

const listed = (flows: readonly string[]): string =>
  flows.slice(0, MAX_NAMED_FLOWS).join(', ') + (flows.length > MAX_NAMED_FLOWS ? ', …' : '');

function byChannel(references: readonly Reference[]): Map<string, Reference[]> {
  const channels = new Map<string, Reference[]>();
  for (const reference of references)
    channels.set(reference.channelId, [...(channels.get(reference.channelId) ?? []), reference]);
  return channels;
}

/** What the notices of a controller are worked out from. */
export interface AttentionFacts extends Pick<WagoDiagnostics, 'controllerId' | 'incompatible' | 'references'> {
  configuration: Pick<WagoDiagnostics['configuration'], 'rejected' | 'appliedRevision'>;
  faults: readonly Pick<WagoDiagnostics['faults'][number], 'channelId' | 'code'>[];
}

/** What an administrator should look at: the configuration, faults, and flows that do not fit it. */
export function controllerAttention(diagnostics: AttentionFacts, parts: readonly DevicePart[]): DeviceAttention[] {
  const items: DeviceAttention[] = [];
  const page = controllerPath(diagnostics.controllerId);
  // The runtime and the registration are looked at on the Settings tab; the rest on the Configuration tab.
  const links: Record<string, string> = { incompatible: `${page}/settings` };
  const add = (key: string, severity: DeviceAttention['severity'], en: string, de: string) =>
    items.push({ key, severity, text: { en, de }, link: links[key] ?? `${page}/configuration` });
  const nameOf = (channelId: string): DeviceText =>
    parts.find(({ key }) => key === channelId)?.name ?? { en: channelId, de: channelId };
  const { configuration, faults, references, incompatible } = diagnostics;

  if (incompatible)
    add(
      'incompatible',
      'danger',
      'The runtime on the controller does not fit this plugin version. Update it.',
      'Die Laufzeit auf dem Controller passt nicht zu dieser Plugin-Version. Aktualisieren Sie sie.',
    );
  if (configuration.rejected)
    add(
      'configuration-rejected',
      'warning',
      'The controller rejected the last published configuration.',
      'Der Controller hat die zuletzt veröffentlichte Konfiguration abgelehnt.',
    );
  if (configuration.appliedRevision === null)
    add(
      'configuration-missing',
      'info',
      'The controller has not applied a configuration yet, so it has no channels.',
      'Der Controller hat noch keine Konfiguration übernommen und daher keine Kanäle.',
    );
  for (const { channelId, code } of faults) {
    const [name, fault] = [nameOf(channelId), FAULTS[code] ?? { en: code, de: code }];
    add(
      `fault:${channelId}`,
      'warning',
      `Fault on "${name.en}": ${fault.en}.`,
      `Störung an „${name.de}“: ${fault.de}.`,
    );
  }
  for (const [channelId, invalid] of byChannel(references.filter((reference) => reference.invalid))) {
    const [name, flows] = [nameOf(channelId), listed(flowsOf(invalid))];
    add(
      `flow:${channelId}`,
      'warning',
      channelId
        ? `Flows use the channel "${name.en}" in a way the applied configuration does not allow: ${flows}.`
        : `Flows use this controller without a selected channel: ${flows}.`,
      channelId
        ? `Flows verwenden den Kanal „${name.de}“ auf eine Weise, die die übernommene Konfiguration nicht zulässt: ${flows}.`
        : `Flows verwenden diesen Controller ohne ausgewählten Kanal: ${flows}.`,
    );
  }
  for (const [channelId, shared] of byChannel(references.filter((reference) => reference.conflict))) {
    const [name, flows] = [nameOf(channelId), listed(flowsOf(shared))];
    add(
      `shared:${channelId}`,
      'info',
      `The output "${name.en}" is controlled by several flows: ${flows}. This is allowed.`,
      `Der Ausgang „${name.de}“ wird von mehreren Flows gesteuert: ${flows}. Das ist erlaubt.`,
    );
  }
  return items;
}
