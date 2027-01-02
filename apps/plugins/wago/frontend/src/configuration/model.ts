import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { availableDigitalTerminals } from '../../../backend/configuration/digital';
import { BUILTIN_MODBUS_PROFILES } from '../../../modbus/model';
import type { ConfigurationEditorMetadata, WagoConfigurationSnapshot } from '../api/client';
import { randomUUID } from './identity';
import englishFields from '../fields.en.json';
import { modbusDisplayName } from './modbus/modbus-labels';
import englishModbus from '../modbus.en.json';
import englishPresets from '../presets.en.json';

export type Channel = WagoConfigurationSnapshot['logicalChannels'][number];

export type PhysicalPoint = WagoConfigurationSnapshot['physicalPoints'][number];

export const emptyConfiguration: WagoConfigurationSnapshot = { version: 1, physicalPoints: [], logicalChannels: [] };

export const emptyMetadata: ConfigurationEditorMetadata = { names: {}, presets: [] };

export function readMetadata(provenance: string | null): ConfigurationEditorMetadata {
  if (!provenance) return emptyMetadata;
  try {
    const parsed = JSON.parse(provenance).editor;
    if (
      parsed &&
      typeof parsed.names === 'object' &&
      parsed.names &&
      !Array.isArray(parsed.names) &&
      Object.values(parsed.names).every((name) => typeof name === 'string') &&
      Array.isArray(parsed.presets)
    )
      return parsed;
  } catch {
    /* Older drafts may not have editor metadata. */
  }
  return emptyMetadata;
}

export function words(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('-', ' ')
    .replaceAll('.', ' · ');
}

export function addDigitalChannel(
  snapshot: WagoConfigurationSnapshot,
  direction: 'input' | 'output',
  newId: () => string = () => randomUUID(),
): { snapshot: WagoConfigurationSnapshot; channel: Channel; point: PhysicalPoint } {
  const terminal = availableDigitalTerminals(snapshot, direction)[0];
  if (!terminal) throw new Error(`All digital ${direction} terminals are assigned.`);
  const point: PhysicalPoint = { id: `point-${newId()}`, hardwareProfile: '751-9301', channel: terminal.channel };
  const channel: Channel = {
    id: `channel-${newId()}`,
    physicalPointId: point.id,
    profile: direction === 'input' ? 'generic-monitored-input' : 'generic-digital-output',
    capabilities: [direction],
    disconnectPolicy: { mode: direction === 'input' ? 'hold' : 'immediate' },
  };
  return {
    snapshot: {
      ...snapshot,
      physicalPoints: [...snapshot.physicalPoints, point],
      logicalChannels: [...snapshot.logicalChannels, channel],
    },
    channel,
    point,
  };
}

/** The translation key and English text that label a configuration data field, if any. */
function fieldLabelEntry(field: string): { key: string; fallback: string } | undefined {
  const normalized = field.replace(/\[\d+\]/g, '');
  for (const candidate of [normalized, normalized.split('.').at(-1) ?? normalized]) {
    const key = candidate.replaceAll('.', '_');
    const fallback = englishFields[key as keyof typeof englishFields];
    if (typeof fallback === 'string') return { key: `fields.${key}`, fallback };
    const modbusFallback = englishModbus[key as keyof typeof englishModbus];
    if (typeof modbusFallback === 'string' && !modbusFallback.includes('{{'))
      return { key: `modbus.${key}`, fallback: modbusFallback };
  }
  return undefined;
}

export function fieldLabel(field: string, t?: TFunction) {
  const entry = fieldLabelEntry(field);
  return entry && (t ? t(entry.key) : entry.fallback);
}

/** Names the part of the configuration a validation or rejection path points at. */
export function pathLabel(
  path: string,
  snapshot: WagoConfigurationSnapshot,
  names: Record<string, string>,
  t?: TFunction,
) {
  const modbus = path.match(/^(?:\$\.)?modbus\.(connections|devices|profiles)\[(\d+)\](.*)$/);
  if (modbus) {
    const collection = modbus[1] as 'connections' | 'devices' | 'profiles';
    const index = Number(modbus[2]);
    const item = snapshot.modbus?.[collection][index];
    const label =
      item && 'name' in item ? item.name : t ? t('fields.connection', { index: index + 1 }) : `Connection ${index + 1}`;
    const field = modbus[3].slice(1);
    return `${label}${field ? ` · ${names[field] ?? fieldLabel(field, t) ?? words(field)}` : ''}`;
  }
  const match = path.match(/^(?:\$\.)?(logicalChannels|physicalPoints)\[(\d+)\](.*)$/);
  if (!match) {
    // `snapshot` is how a controller names the configuration as a whole.
    if (path === '$' || path === 'snapshot') return t ? t('fields.configuration') : 'Configuration';
    const field = path.replace(/^\$\./, '');
    // A section path (`$.modbus`, `$.modbus.connections`) is a data field; an indexed path such as a controller
    // rejection (`snapshot.logicalChannels[1].physicalPointId`) keeps its full location.
    return (field.includes('[') ? undefined : fieldLabel(field, t)) ?? words(field);
  }
  const collection = match[1] as 'logicalChannels' | 'physicalPoints';
  const item = snapshot[collection][Number(match[2])];
  const label =
    item && names[item.id]
      ? names[item.id]
      : t
        ? t(collection === 'logicalChannels' ? 'fields.channelTitle' : 'fields.pointTitle', {
            index: Number(match[2]) + 1,
          })
        : `${collection === 'logicalChannels' ? 'Channel' : 'Physical point'} ${Number(match[2]) + 1}`;
  const field = match[3].slice(1);
  return `${label}${field ? ` · ${fieldLabel(field, t) ?? words(field)}` : ''}`;
}

export function configurationNames(
  snapshot: WagoConfigurationSnapshot | null,
  names: Record<string, string>,
  t?: TFunction,
  translateName: (name: string) => string = (name) => name,
) {
  const modbus = snapshot?.modbus;
  if (!modbus) return names;
  return {
    ...Object.fromEntries([
      ...modbus.connections.map((c, index) => [
        c.id,
        t ? t('fields.connection', { index: index + 1 }) : `Connection ${index + 1}`,
      ]),
      ...modbus.devices.map((d) => [d.id, d.name]),
      ...[...BUILTIN_MODBUS_PROFILES, ...modbus.profiles].map((p) => [
        p.id,
        modbusDisplayName(p, p.name, translateName),
      ]),
    ]),
    ...names,
  };
}

export function presetDisplayName(profile: string, t?: TFunction): string {
  if (!Object.hasOwn(englishPresets.items, profile)) return profile;
  return t
    ? t(`presets.items.${profile}.name`)
    : englishPresets.items[profile as keyof typeof englishPresets.items].name;
}
