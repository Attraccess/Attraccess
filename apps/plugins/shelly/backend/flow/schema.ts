// The editor schema and canvas preview of `plugin.shelly.control`, built from what is known: the registry's devices,
// the selection so far and the components the chosen device reported (null when it could not be read).
import { CONTROL_KINDS, type Localized, type ShellyControlKind } from './kinds';
import type { ControlSelection } from './selection';

export interface DeviceOption {
  id: number;
  name: string;
  model: string | null;
}

export interface SchemaInput {
  devices: DeviceOption[];
  selection: ControlSelection;
  /** The chosen device's components of the chosen kind; null when the device could not be read. */
  componentIds: number[] | null;
  /** The saved device is no longer in the registry. */
  deviceDeleted?: boolean;
}

export const NOT_SELECTED: Localized = { en: 'Not selected', de: 'Nicht ausgewählt' };

export const option = (value: string | number, label: Localized) => ({
  const: value,
  title: label.en,
  translations: { de: { title: label.de } },
});

export const titled = (title: Localized, description?: Localized) => ({
  title: title.en,
  ...(description ? { description: description.en } : {}),
  translations: { de: { title: title.de, ...(description ? { description: description.de } : {}) } },
});

const deviceTitle = (device: DeviceOption) => (device.model ? `${device.name} (${device.model})` : device.name);

const DEVICE_NOTES = {
  none: { en: 'Add the device on the Shelly page first.', de: 'Füge das Gerät zuerst auf der Shelly-Seite hinzu.' },
  deleted: {
    en: 'The saved device was deleted from the registry. Choose another device.',
    de: 'Das gespeicherte Gerät wurde aus der Registrierung entfernt. Wähle ein anderes Gerät.',
  },
} satisfies Record<string, Localized>;

export const DEVICE_TITLE: Localized = { en: 'Device', de: 'Gerät' };

/** The registry's devices, plus the saved one when it was deleted, so the form still shows what the node uses. */
export function deviceProperty(devices: DeviceOption[], deviceId: number | null, deviceDeleted = false) {
  const options = devices.map((device) => ({ const: device.id, title: deviceTitle(device) }));
  const deleted = deviceDeleted ? deviceId : null;
  const note = deleted !== null ? DEVICE_NOTES.deleted : devices.length === 0 ? DEVICE_NOTES.none : undefined;
  return {
    type: 'integer',
    ...titled(DEVICE_TITLE, note),
    oneOf:
      deleted === null
        ? options
        : [...options, option(deleted, { en: `#${deleted} (deleted)`, de: `#${deleted} (gelöscht)` })],
    refreshesSchema: true,
  };
}

const COMPONENT_NOTES = {
  deviceDeleted: {
    en: 'The device was deleted from the registry: only the saved choice is shown.',
    de: 'Das Gerät wurde aus der Registrierung entfernt: Nur die gespeicherte Auswahl wird angezeigt.',
  },
  unreadable: {
    en: 'The device cannot be read now: only the saved choice is shown.',
    de: 'Das Gerät ist gerade nicht lesbar: Nur die gespeicherte Auswahl wird angezeigt.',
  },
  outputGone: {
    en: 'The device no longer reports this output.',
    de: 'Das Gerät meldet diesen Ausgang nicht mehr.',
  },
  noOutputs: { en: 'This device has no such output.', de: 'Dieses Gerät hat keinen solchen Ausgang.' },
} satisfies Record<string, Localized>;

/** Why the output list is not simply the device's: deleted, unreadable, the saved output gone, or none at all. */
function componentIdNote(input: SchemaInput): Localized | undefined {
  const { selection, componentIds: ids } = input;
  if (input.deviceDeleted) return COMPONENT_NOTES.deviceDeleted;
  if (ids === null) return selection.deviceId === null ? undefined : COMPONENT_NOTES.unreadable;
  if (selection.componentId !== null && !ids.includes(selection.componentId)) return COMPONENT_NOTES.outputGone;
  return ids.length === 0 ? COMPONENT_NOTES.noOutputs : undefined;
}

/**
 * The outputs to offer: the device's, plus the saved one when the device does not list it (only that one while the
 * device cannot be read), so a saved choice never silently disappears from the form.
 */
function componentIdOptions(kind: ShellyControlKind, selection: ControlSelection, ids: number[] | null) {
  const options = (ids ?? []).map((id) => option(id, kind.componentLabel(id)));
  const saved = selection.componentId;
  if (saved === null || ids?.includes(saved)) return options;
  const label = kind.componentLabel(saved);
  const gone = { en: `${label.en} (not on the device)`, de: `${label.de} (nicht am Gerät)` };
  return [...options, option(saved, ids === null ? label : gone)];
}

function componentIdProperty(input: SchemaInput) {
  const { selection, componentIds: ids } = input;
  return {
    type: 'integer',
    ...titled({ en: 'Output', de: 'Ausgang' }, componentIdNote(input)),
    oneOf: selection.kind ? componentIdOptions(selection.kind, selection, ids) : [],
    ...(ids?.length === 1 ? { default: ids[0] } : {}),
    refreshesSchema: true,
  };
}

function componentProperty(input: SchemaInput) {
  return {
    type: 'object',
    ...titled({ en: 'Component', de: 'Komponente' }),
    required: ['kind', 'id'],
    properties: {
      kind: {
        type: 'string',
        ...titled({ en: 'Kind', de: 'Art' }),
        oneOf: CONTROL_KINDS.map((kind) => option(kind.kind, kind.label)),
        ...(CONTROL_KINDS.length === 1 ? { default: CONTROL_KINDS[0].kind } : {}),
        refreshesSchema: true,
      },
      id: componentIdProperty(input),
    },
  };
}

export const FAILURE_BEHAVIOR_PROPERTY = {
  type: 'string',
  ...titled({ en: 'On failure', de: 'Bei Fehler' }),
  oneOf: [
    option('fail-flow', { en: 'Fail flow', de: 'Flow abbrechen' }),
    option('failure-output', { en: 'Use failure output', de: 'Fehlerausgang nutzen' }),
    option('log-and-continue', { en: 'Log and continue', de: 'Protokollieren und weiter' }),
  ],
  default: 'fail-flow',
};

export const previewRow = (label: Localized, value: Localized) => ({
  label: label.en,
  value: value.en,
  translations: { de: { label: label.de, value: value.de } },
});

export const deviceRow = (name: string | null) =>
  previewRow(DEVICE_TITLE, name ? { en: name, de: name } : NOT_SELECTED);

/** At most three plain rows for the canvas: device, output and action. */
export function previewRows(deviceName: string | null, selection: ControlSelection) {
  const { kind, componentId, action } = selection;
  const component = kind && componentId !== null ? kind.componentLabel(componentId) : NOT_SELECTED;
  const actionLabel = kind?.actions.find((candidate) => candidate.id === action)?.label ?? NOT_SELECTED;
  return [
    deviceRow(deviceName),
    previewRow({ en: 'Output', de: 'Ausgang' }, component),
    previewRow({ en: 'Action', de: 'Aktion' }, actionLabel),
  ];
}

export function editorSchema(input: SchemaInput): Record<string, unknown> {
  const { devices, selection } = input;
  const device = devices.find((candidate) => candidate.id === selection.deviceId);
  const kind = selection.kind ?? (CONTROL_KINDS.length === 1 ? CONTROL_KINDS[0] : null);
  return {
    dynamic: true,
    type: 'object',
    required: ['deviceId', 'component', 'action'],
    properties: {
      deviceId: deviceProperty(devices, selection.deviceId, input.deviceDeleted),
      component: componentProperty({ ...input, selection: { ...selection, kind } }),
      action: {
        type: 'string',
        ...titled({ en: 'Action', de: 'Aktion' }),
        oneOf: (kind?.actions ?? []).map((action) => option(action.id, action.label)),
      },
      failureBehavior: FAILURE_BEHAVIOR_PROPERTY,
    },
    preview: previewRows(device ? device.name : selection.deviceId === null ? null : `#${selection.deviceId}`, {
      ...selection,
      kind,
    }),
  };
}
