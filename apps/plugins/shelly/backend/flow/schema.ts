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
}

const NOT_SELECTED: Localized = { en: 'Not selected', de: 'Nicht ausgewählt' };

const option = (value: string | number, label: Localized) => ({
  const: value,
  title: label.en,
  translations: { de: { title: label.de } },
});

const titled = (title: Localized, description?: Localized) => ({
  title: title.en,
  ...(description ? { description: description.en } : {}),
  translations: { de: { title: title.de, ...(description ? { description: description.de } : {}) } },
});

const deviceTitle = (device: DeviceOption) => (device.model ? `${device.name} (${device.model})` : device.name);

function deviceProperty(devices: DeviceOption[]) {
  return {
    type: 'integer',
    ...titled(
      { en: 'Device', de: 'Gerät' },
      devices.length === 0
        ? { en: 'Add the device on the Shelly page first.', de: 'Füge das Gerät zuerst auf der Shelly-Seite hinzu.' }
        : undefined,
    ),
    oneOf: devices.map((device) => ({ const: device.id, title: deviceTitle(device) })),
    refreshesSchema: true,
  };
}

/** The component ids to offer: the device's, or only the stored one while the device cannot be read. */
function componentIdProperty(kind: ShellyControlKind | null, selection: ControlSelection, ids: number[] | null) {
  const offered = ids ?? (selection.componentId === null ? [] : [selection.componentId]);
  const description: Localized | undefined =
    ids === null
      ? selection.deviceId === null
        ? undefined
        : {
            en: 'The device cannot be read now: only the saved choice is shown.',
            de: 'Das Gerät ist gerade nicht lesbar: Nur die gespeicherte Auswahl wird angezeigt.',
          }
      : ids.length === 0
        ? { en: 'This device has no such output.', de: 'Dieses Gerät hat keinen solchen Ausgang.' }
        : undefined;
  return {
    type: 'integer',
    ...titled({ en: 'Output', de: 'Ausgang' }, description),
    oneOf: kind ? offered.map((id) => option(id, kind.componentLabel(id))) : [],
    ...(ids?.length === 1 ? { default: ids[0] } : {}),
    refreshesSchema: true,
  };
}

function componentProperty(input: SchemaInput) {
  const { selection } = input;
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
      id: componentIdProperty(selection.kind, selection, input.componentIds),
    },
  };
}

const FAILURE_BEHAVIOR_PROPERTY = {
  type: 'string',
  ...titled({ en: 'On failure', de: 'Bei Fehler' }),
  oneOf: [
    option('fail-flow', { en: 'Fail flow', de: 'Flow abbrechen' }),
    option('failure-output', { en: 'Use failure output', de: 'Fehlerausgang nutzen' }),
    option('log-and-continue', { en: 'Log and continue', de: 'Protokollieren und weiter' }),
  ],
  default: 'fail-flow',
};

/** At most three plain rows for the canvas: device, output and action. */
export function previewRows(deviceName: string | null, selection: ControlSelection) {
  const { kind, componentId, action } = selection;
  const component = kind && componentId !== null ? kind.componentLabel(componentId) : NOT_SELECTED;
  const actionLabel = kind?.actions.find((candidate) => candidate.id === action)?.label ?? NOT_SELECTED;
  const row = (label: Localized, value: Localized) => ({
    label: label.en,
    value: value.en,
    translations: { de: { label: label.de, value: value.de } },
  });
  return [
    row({ en: 'Device', de: 'Gerät' }, deviceName ? { en: deviceName, de: deviceName } : NOT_SELECTED),
    row({ en: 'Output', de: 'Ausgang' }, component),
    row({ en: 'Action', de: 'Aktion' }, actionLabel),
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
      deviceId: deviceProperty(devices),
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
