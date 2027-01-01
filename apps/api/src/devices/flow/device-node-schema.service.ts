// The settings of the six device nodes: device, part, what of it and what the node needs to know about that, each choice
// narrowing the next. Built from what the providers describe; nobody types an ID.
import type { DeviceAction, DeviceDescription, DevicePart, DeviceText } from '@attraccess/plugins-backend-sdk';
import { MAIN_DEVICE_PART } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { COMPANION_PROVIDER } from '../core-providers';
import { deviceKeyOf } from '../directory/node-use';
import { within } from '../model/deadline';
import { RecentLists } from '../model/recent-lists';
import { replacedKeys } from '../model/replaced';
import { partOf, stateOf } from '../model/device-model';
import type { DevicePictureDto } from '../pictures/device-picture.dto';
import { DevicePictureService } from '../pictures/device-picture.service';
import {
  actionKeyOf,
  conditionChoices,
  deviceRefOf,
  eventKeyOf,
  partKeyOf,
  partKeysOf,
  waitForOf,
  type Config,
  type DeviceRef,
} from '../model/node-config';
import {
  DeviceProviderRegistry,
  DeviceProviderUnavailableError,
  type RegisteredProvider,
} from '../provider-registry.service';
import {
  ACTION,
  argumentFields,
  conditionFields,
  described,
  DEVICE,
  EVENT,
  failureBehaviorProperty,
  filterFields,
  healthFields,
  hidden,
  includeMissedProperty,
  labelProperty,
  notice,
  PART,
  PARTS,
  READ_FROM,
  READ_FROM_TEXTS,
  readFromProperty,
  START_WHEN,
  startFields,
  STATE,
  CONDITION,
  timeoutFields,
  titled,
  waitForProperty,
  type Fields,
  type Property,
} from './device-node-fields';
import type { DeviceNodeKind } from './device-node-kind';
import {
  conditionText,
  healthText,
  joinedTexts,
  NOT_SELECTED,
  previewRow,
  sameText,
  startText,
  upTo,
  type PreviewRow,
} from './device-node-preview';
import { settingErrors, type FieldError } from './device-node-validation';

/** How long a provider may take to list or describe devices for the editor. */
const DESCRIBE_MS = 5_000;

/** A device as the picker offers it. */
export type DeviceChoice = {
  provider: string;
  providerName: string;
  deviceId: string;
  title: string;
  /** What the provider calls the device, such as "iPad". */
  kind?: DeviceText;
  picture: DevicePictureDto;
};

/** What could be found out about the node's device. `reason` says why not. */
type Found = { description: DeviceDescription | null | undefined; reason: 'missing' | 'unavailable' | null };

type Usable = (part: DevicePart) => boolean;

const USABLE: Record<Exclude<DeviceNodeKind, 'health' | 'wait'>, Usable> = {
  changed: (part) => part.states.length > 0,
  read: (part) => part.states.length > 0,
  event: (part) => part.events.length > 0,
  control: (part) => part.actions.length > 0,
};

const NOTHING_USABLE: Record<Exclude<DeviceNodeKind, 'health'>, DeviceText> = {
  changed: { en: 'This device has no states.', de: 'Dieses Gerät hat keine Zustände.' },
  read: { en: 'This device has no states.', de: 'Dieses Gerät hat keine Zustände.' },
  event: { en: 'This device has no events.', de: 'Dieses Gerät hat keine Ereignisse.' },
  wait: {
    en: 'This device has nothing to wait for here.',
    de: 'Dieses Gerät hat hier nichts, worauf gewartet werden kann.',
  },
  control: { en: 'This device cannot be controlled.', de: 'Dieses Gerät lässt sich nicht steuern.' },
};

const forEventOf = (kind: DeviceNodeKind, config: Config): boolean =>
  kind === 'event' || (kind === 'wait' && waitForOf(config) === 'event');

/** The parts of a device that this node can use. */
function usableParts(kind: Exclude<DeviceNodeKind, 'health'>, config: Config, device: DeviceDescription): DevicePart[] {
  if (kind !== 'wait') return device.parts.filter(USABLE[kind]);
  const forEvent = forEventOf(kind, config);
  return device.parts.filter((part) =>
    forEvent ? part.events.length > 0 : part.states.some((state) => conditionChoices(state).length > 0),
  );
}

/** The part that is chosen without asking: the only one, or the only one that is not secondary. */
function defaultPart(parts: readonly DevicePart[]): DevicePart | null {
  if (parts.length === 1) return parts[0];
  const primary = parts.filter((part) => part.secondary !== true);
  return primary.length === 1 ? primary[0] : null;
}

const isImplicit = (device: DeviceDescription) => device.parts.length === 1 && device.parts[0].key === MAIN_DEVICE_PART;

/** Of the Companions, only an iPad can say that it is locked. */
const confirms = (part: DevicePart, action: string) =>
  part.actions.some((candidate) => candidate.key === action && candidate.confirms);

const IPAD_LOCK: [title: DeviceText, description: DeviceText] = [
  { en: 'Leave “On failure” on “Fail flow”', de: '„Bei Fehler“ auf „Flow abbrechen“ lassen' },
  {
    en: 'An iPad can only lock itself while its app is open. With any other choice, a session can end although the iPad is still open.',
    de: 'Ein iPad kann sich nur sperren, solange seine App geöffnet ist. Bei jeder anderen Auswahl kann eine Sitzung enden, obwohl das iPad noch offen ist.',
  },
];

const partChoices = (parts: readonly DevicePart[]) => parts.map(({ key, name }) => ({ const: key, ...titled(name) }));

@Injectable()
export class DeviceNodeSchemaService {
  /** The devices of one provider; null when it did not answer. */
  private readonly lists: RecentLists<readonly DeviceDescription[] | null>;

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly pictures: DevicePictureService,
  ) {
    // The editor asks for the settings several times per change. A device that was just saved is offered at once.
    this.lists = new RecentLists(registry, (key) => within(DESCRIBE_MS, this.registry.list(key)).catch(() => null));
  }

  /**
   * Every device of every provider that can be listed now, by name. Replaced devices are left out, except `keep`: a
   * node that names one still shows it.
   */
  async choices(
    keep: DeviceRef | null = null,
  ): Promise<{ devices: DeviceChoice[]; unavailable: RegisteredProvider[] }> {
    const providers = this.registry.all();
    const lists = await Promise.all(providers.map(({ key }) => this.lists.get(key)));
    const hidden = replacedKeys(
      providers.flatMap(({ key }, index) =>
        (lists[index] ?? []).map((description) => ({
          device: { provider: key, deviceId: description.id },
          description,
        })),
      ),
    );
    if (keep) hidden.delete(deviceKeyOf(keep));
    const devices = providers.flatMap(({ key, provider }, index) =>
      (lists[index] ?? [])
        .filter(({ id }) => !hidden.has(deviceKeyOf({ provider: key, deviceId: id })))
        .map((device) => ({
          provider: key,
          providerName: provider.name,
          deviceId: device.id,
          title: device.name,
          ...(device.kind ? { kind: device.kind } : {}),
          keys: device.picture,
        })),
    );
    devices.sort((a, b) => a.title.localeCompare(b.title) || a.providerName.localeCompare(b.providerName));
    const pictures = await this.pictures.views(
      devices.map(({ provider, deviceId, keys }) => ({ provider, deviceId, picture: keys })),
    );
    return {
      devices: devices.map(({ keys: _keys, ...device }, index) => ({ ...device, picture: pictures[index] })),
      unavailable: providers.filter((_, index) => lists[index] === null),
    };
  }

  private async find(device: DeviceRef | null): Promise<Found> {
    if (!device) return { description: undefined, reason: null };
    try {
      const found = await within(
        DESCRIBE_MS,
        this.registry.describe(device.provider, device.deviceId).then((description) => ({ description })),
      );
      return found ? { ...found, reason: null } : { description: undefined, reason: 'unavailable' };
    } catch (error) {
      if (!(error instanceof DeviceProviderUnavailableError)) throw error;
      return { description: undefined, reason: error.reason === 'provider_missing' ? 'missing' : 'unavailable' };
    }
  }

  async validate(kind: DeviceNodeKind, config: Config): Promise<FieldError[]> {
    const { description } = await this.find(deviceRefOf(config));
    return settingErrors(kind, config, description);
  }

  /** The canvas needs the names of what is chosen only: one device, not the whole list. */
  async preview(kind: DeviceNodeKind, config: Config): Promise<PreviewRow[]> {
    const device = deviceRefOf(config);
    const found = await this.find(device);
    return previewOf(kind, config, device, found, this.providerName(device));
  }

  private providerName(device: DeviceRef | null): string | null {
    return device && (this.registry.get(device.provider)?.provider.name ?? device.provider);
  }

  /** The node's config schema for what is selected so far (`dynamic`, refreshed on every selection). */
  async schema(kind: DeviceNodeKind, config: Config): Promise<Record<string, unknown>> {
    const device = deviceRefOf(config);
    const [{ devices, unavailable }, found] = await Promise.all([this.choices(device), this.find(device)]);
    const fields: Fields = {
      properties: {
        provider: hidden({ type: 'string' }),
        deviceId: { type: 'string', controlKind: 'device', devices, refreshesSchema: true, ...titled(DEVICE) },
      },
      required: ['deviceId'],
    };
    for (const entry of unavailable) {
      fields.properties[`notice_${entry.key}`] = notice(
        'info',
        { en: `${entry.provider.name} cannot be asked now`, de: `${entry.provider.name} antwortet gerade nicht` },
        entry.notReady ?? { en: 'Its devices are missing in the list.', de: 'Die Geräte fehlen in der Liste.' },
      );
    }
    const complete = this.addSettings(kind, config, device, found, fields);
    if (kind === 'wait') Object.assign(fields.properties, timeoutFields());
    if (kind === 'read' || kind === 'wait' || kind === 'control') {
      fields.properties.failureBehavior = failureBehaviorProperty();
    }
    fields.properties.label = labelProperty(kind);
    fields.required.push('label');
    if (!complete) keepOthers(config, fields.properties);
    return {
      dynamic: true,
      type: 'object',
      ...fields,
      preview: previewOf(kind, config, device, found, this.providerName(device)),
    };
  }

  /** False when something the node names is not there (now): its other settings must not get lost. */
  private addSettings(
    kind: DeviceNodeKind,
    config: Config,
    device: DeviceRef | null,
    { description, reason }: Found,
    fields: Fields,
  ): boolean {
    if (kind === 'health') {
      const health = healthFields(config);
      Object.assign(fields.properties, health.properties);
      fields.required.push(...health.required);
    }
    if (!device) return true;
    if (!description) {
      fields.properties.notice_device = missingNotice(this.providerName(device) ?? '', description === null, reason);
      return false;
    }
    if (kind === 'health') return true;
    if (kind === 'wait') fields.properties.waitFor = waitForProperty();
    const parts = usableParts(kind, config, description);
    if (parts.length === 0) {
      fields.properties.notice_device = notice('warning', NOTHING_USABLE[kind], { en: '', de: '' });
      return false;
    }
    if (kind === 'control') return addControl(config, description, parts, fields);
    return addPart(kind, config, description, parts, fields);
  }
}

function missingNotice(provider: string, gone: boolean, reason: Found['reason']): Property {
  if (gone) {
    return notice(
      'warning',
      { en: 'The device no longer exists', de: 'Das Gerät gibt es nicht mehr' },
      {
        en: 'Select another device. Until then the flow cannot use this node.',
        de: 'Ein anderes Gerät auswählen. Bis dahin kann der Flow diesen Knoten nicht nutzen.',
      },
    );
  }
  return reason === 'missing'
    ? notice(
        'warning',
        { en: `"${provider}" is missing`, de: `„${provider}“ fehlt` },
        {
          en: 'The plugin this device belongs to is not installed, disabled or not licensed. The settings of this node are kept.',
          de: 'Das Plugin, zu dem dieses Gerät gehört, ist nicht installiert, deaktiviert oder nicht lizenziert. Die Einstellungen dieses Knotens bleiben erhalten.',
        },
      )
    : notice(
        'warning',
        { en: `${provider} cannot be asked now`, de: `${provider} antwortet gerade nicht` },
        {
          en: 'The settings of this node are kept and can be changed once it answers again.',
          de: 'Die Einstellungen dieses Knotens bleiben erhalten und lassen sich ändern, sobald es wieder antwortet.',
        },
      );
}

/** Settings without a field now are kept, not shown. */
function keepOthers(config: Config, properties: Record<string, Property>): void {
  for (const key of Object.keys(config)) properties[key] ??= hidden();
}

function addPart(
  kind: 'changed' | 'event' | 'read' | 'wait',
  config: Config,
  device: DeviceDescription,
  parts: readonly DevicePart[],
  { properties, required }: Fields,
): boolean {
  const preselected = defaultPart(parts);
  properties.part = isImplicit(device)
    ? hidden({ type: 'string', default: MAIN_DEVICE_PART })
    : {
        type: 'string',
        ...titled(PART),
        oneOf: partChoices(parts),
        ...(preselected ? { default: preselected.key } : {}),
        refreshesSchema: true,
      };
  required.push('part');
  // The editor fills in a preselected part without asking for the schema again: count it as chosen, so its states show
  // at once.
  const key = partKeyOf(config) ?? preselected?.key;
  const part = parts.find((candidate) => candidate.key === key);
  if (!part) return key === undefined;
  return forEventOf(kind, config)
    ? addEvent(kind, config, part, { properties, required })
    : addState(kind, config, part, { properties, required });
}

function addEvent(kind: DeviceNodeKind, config: Config, part: DevicePart, { properties, required }: Fields): boolean {
  const only = part.events.length === 1 ? part.events[0].key : undefined;
  properties.event = {
    type: 'string',
    ...titled(EVENT),
    oneOf: part.events.map(({ key, name }) => ({ const: key, ...titled(name) })),
    ...(only ? { default: only } : {}),
    refreshesSchema: true,
  };
  required.push('event');
  const key = eventKeyOf(config) ?? only;
  const event = part.events.find((candidate) => candidate.key === key);
  if (!event) return key === undefined;
  Object.assign(properties, filterFields(event));
  if (kind === 'event' && event.recoversMissed) properties.includeMissed = includeMissedProperty();
  return true;
}

function addState(kind: DeviceNodeKind, config: Config, part: DevicePart, { properties, required }: Fields): boolean {
  const states = kind === 'wait' ? part.states.filter((state) => conditionChoices(state).length > 0) : part.states;
  const only = states.length === 1 ? states[0].key : undefined;
  properties.state = {
    type: 'string',
    ...titled(STATE),
    oneOf: states.map(({ key, name, unit }) => ({
      const: key,
      ...titled(unit ? { en: `${name.en} (${unit})`, de: `${name.de} (${unit})` } : name),
    })),
    ...(only ? { default: only } : {}),
    refreshesSchema: true,
  };
  required.push('state');
  const key = (typeof config.state === 'string' && config.state) || only;
  const state = states.find((candidate) => candidate.key === key);
  if (!state) return key === undefined;
  if (kind === 'read') {
    // A state that is only ever pushed cannot be asked for: nothing to choose.
    if (state.readable) properties.readFrom = readFromProperty();
    return true;
  }
  const fields = kind === 'changed' ? startFields(config, state) : conditionFields(state);
  Object.assign(properties, fields.properties);
  required.push(...fields.required);
  return true;
}

function addControl(
  config: Config,
  device: DeviceDescription,
  parts: readonly DevicePart[],
  { properties, required }: Fields,
): boolean {
  const preselected = defaultPart(parts);
  const fallback = preselected ? { default: [preselected.key] } : {};
  properties.parts = isImplicit(device)
    ? hidden({ type: 'array', items: { type: 'string' }, ...fallback })
    : {
        type: 'array',
        ...described(PARTS, {
          en: 'Every one gets the action; the node continues on the worst result.',
          de: 'Jedes erhält die Aktion; der Knoten folgt dem schlechtesten Ergebnis.',
        }),
        minItems: 1,
        uniqueItems: true,
        items: { type: 'string', ...titled(PART), oneOf: partChoices(parts) },
        ...fallback,
        refreshesSchema: true,
      };
  required.push('parts');
  const saved = partKeysOf(config);
  const keys = saved.length > 0 ? saved : preselected ? [preselected.key] : [];
  const chosen = parts.filter((part) => keys.includes(part.key));
  if (chosen.length === 0) return keys.length === 0;
  const actions = chosen[0].actions.filter(({ key }) =>
    chosen.every((part) => part.actions.some((action) => action.key === key)),
  );
  const only = actions.length === 1 ? actions[0].key : undefined;
  properties.action = {
    type: 'string',
    ...titled(ACTION),
    oneOf: actions.map(({ key, name }) => ({ const: key, ...titled(name) })),
    ...(only ? { default: only } : {}),
    refreshesSchema: true,
  };
  required.push('action');
  const key = actionKeyOf(config) ?? only;
  if (!actions.some((action) => action.key === key)) return key === undefined;
  if (deviceRefOf(config)?.provider === COMPANION_PROVIDER && key === 'lock' && confirms(chosen[0], key))
    properties.notice_action = notice('info', ...IPAD_LOCK);
  const fields = argumentFields(
    chosen.map((part) => part.actions.find((action) => action.key === key) as DeviceAction),
  );
  Object.assign(properties, fields.properties);
  required.push(...fields.required);
  return chosen.length === keys.length;
}

// --- canvas preview --------------------------------------------------------------------------------

function deviceText(device: DeviceRef | null, { description, reason }: Found, provider: string | null): DeviceText {
  if (!device) return NOT_SELECTED;
  if (description) return sameText(description.name);
  if (description === null) return { en: 'No longer exists', de: 'Gibt es nicht mehr' };
  return reason === 'missing'
    ? { en: `"${provider}" is missing`, de: `„${provider}“ fehlt` }
    : { en: `${provider} cannot be asked now`, de: `${provider} antwortet gerade nicht` };
}

/** At most four rows: which device, which part, what of it, and when or how. */
function previewOf(
  kind: DeviceNodeKind,
  config: Config,
  device: DeviceRef | null,
  found: Found,
  provider: string | null,
): PreviewRow[] {
  const description = found.description ?? null;
  const rows = [previewRow(DEVICE, deviceText(device, found, provider))];
  if (!device) return rows;
  if (kind === 'health') return [...rows, previewRow(START_WHEN, healthText(config))];
  const keys = kind === 'control' ? partKeysOf(config) : [partKeyOf(config)].filter((key) => key !== null);
  if (!description || !isImplicit(description)) {
    const names = keys.map((key) => partOf(description, key)?.name ?? sameText(key));
    rows.push(previewRow(keys.length > 1 ? PARTS : PART, names.length > 0 ? joinedTexts(names) : NOT_SELECTED));
  }
  const named = (key: string | null, name: DeviceText | undefined) => name ?? (key ? sameText(key) : NOT_SELECTED);
  const part = keys.length > 0 ? partOf(description, keys[0]) : null;
  if (kind === 'control') {
    const key = actionKeyOf(config);
    return [...rows, previewRow(ACTION, named(key, part?.actions.find((action) => action.key === key)?.name))];
  }
  if (forEventOf(kind, config)) {
    const key = eventKeyOf(config);
    const text = named(key, part?.events.find((event) => event.key === key)?.name);
    return [...rows, previewRow(EVENT, kind === 'wait' ? upTo(config, text) : text)];
  }
  const key = typeof config.state === 'string' && config.state !== '' ? config.state : null;
  const state = part && key ? stateOf(description, part.key, key) : null;
  rows.push(previewRow(STATE, named(key, state?.name)));
  if (!state) return rows;
  if (kind === 'changed') return [...rows, previewRow(START_WHEN, startText(config, state))];
  if (kind === 'wait') return [...rows, previewRow(CONDITION, upTo(config, conditionText(config, state)))];
  if (!state.readable) return rows;
  return [...rows, previewRow(READ_FROM, config.readFrom === 'last' ? READ_FROM_TEXTS.last : READ_FROM_TEXTS.device)];
}
