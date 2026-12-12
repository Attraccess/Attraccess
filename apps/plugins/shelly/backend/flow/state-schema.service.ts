// The settings of the Shelly state changed and read state nodes: device, part, value and what the node needs to know about
// it, each choice narrowing the next. Built from what the device reports; nobody ever types a component name.
import type {
  PluginFlowNodePreviewRow,
  PluginFlowNodeSchemaContext,
  PluginFlowNodeValidationContext,
  PluginFlowNodeValidationError,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { AdminPasswordUnavailableException } from '../devices/device-errors';
import { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import {
  kindLabel,
  partLabel,
  partsOf,
  valueDefinition,
  VALUES,
  type Part,
  type ValueDefinition,
} from '../state/values';
import { EDITOR_STATUS_TIMEOUT_MS } from './control.service';
import type { Localized } from './kinds';
import {
  DEVICE_TITLE,
  deviceProperty,
  deviceRow,
  FAILURE_BEHAVIOR_PROPERTY,
  NOT_SELECTED,
  option,
  previewRow,
  titled,
} from './schema';
import { deviceIdOf, FAILURE_BEHAVIORS } from './selection';
import { componentOf, kindOf, partIdOf, type Config } from './state-config';
import { START_WHEN_TITLE, startErrors, startFields, startText } from './state-fields';

export type StateNodeKind = 'changed' | 'read';
type Errors = PluginFlowNodeValidationError[];

/** The answer of a device, or that it gave none, holds for this long: every choice in the editor asks again. */
export const OFFER_CACHE_MS = 5000;

const PART_TITLE: Localized = { en: 'Part', de: 'Teil' };
const VALUE_TITLE: Localized = { en: 'Value', de: 'Wert' };

const PART_NOTES = {
  default: { en: 'The part of the device the value belongs to.', de: 'Das Teil des Geräts, zu dem der Wert gehört.' },
  deleted: {
    en: 'The device was deleted from the registry: only the saved choice is shown.',
    de: 'Das Gerät wurde aus der Registrierung entfernt: Nur die gespeicherte Auswahl wird angezeigt.',
  },
  unreadable: {
    en: 'The device cannot be read now: only a saved choice is shown. Try again when the device is online.',
    de: 'Das Gerät ist gerade nicht lesbar: Nur eine gespeicherte Auswahl wird angezeigt. Versuche es erneut, wenn das Gerät online ist.',
  },
  password: {
    en: 'The device needs its admin password: store the current one on the Shelly page first.',
    de: 'Das Gerät verlangt sein Admin-Passwort: Hinterlege zuerst das aktuelle auf der Shelly-Seite.',
  },
  generation: {
    en: 'The type of this device is not known yet: re-probe it on the Shelly page first.',
    de: 'Der Typ dieses Geräts ist noch nicht bekannt: Prüfe das Gerät zuerst auf der Shelly-Seite erneut.',
  },
  nothing: { en: 'This device has no part with such values.', de: 'Dieses Gerät hat kein Teil mit solchen Werten.' },
} satisfies Record<string, Localized>;

/** A device's parts as far as the editor knows them: null when the device cannot be read now. */
type Offer = { parts: Part[] | null; note: Localized };

/**
 * The offered choices, plus the saved one while the device cannot be read. A choice the device is known not to have is not
 * offered: the editor then marks the field and asks for another one before the settings can be saved.
 */
function choices<T extends string | number>(
  offered: readonly T[],
  saved: T | null,
  label: (value: T) => Localized,
  isKnown: boolean,
) {
  const values = isKnown || saved === null || offered.includes(saved) ? offered : [...offered, saved];
  return values.map((value) => option(value, label(value)));
}

/** Names the saved choice that is gone, since the field itself shows none. */
const DEVICE_GONE = (deviceId: number): Localized => ({
  en: `Device #${deviceId} was deleted from the registry. Choose another device.`,
  de: `Gerät #${deviceId} wurde aus der Registrierung entfernt. Wähle ein anderes Gerät.`,
});
const PART_GONE = (part: Localized): Localized => ({
  en: `${part.en} is not on this device.`,
  de: `${part.de} gibt es an diesem Gerät nicht.`,
});
const VALUE_GONE = (value: Localized): Localized => ({
  en: `This part does not offer ${value.en}.`,
  de: `Dieses Teil bietet ${value.de} nicht an.`,
});

const only = <T>(values: readonly T[]): T | null => (values.length === 1 ? values[0] : null);
const defaultTo = (value: unknown) => (value === null ? {} : { default: value });

const valueTitle = ({ label, unit }: ValueDefinition): Localized =>
  unit ? { en: `${label.en} (${unit})`, de: `${label.de} (${unit})` } : label;

/** The part fields and the part they leave selected, preselected ones included: the editor fills those in by itself. */
function partProperty(config: Config, { parts, note }: Offer) {
  const kinds = [...new Set((parts ?? []).map(({ component }) => component.kind))];
  const kind = kindOf(config) ?? only(kinds);
  const ids = (parts ?? []).filter(({ component }) => component.kind === kind).map(({ component }) => component.id);
  const id = partIdOf(config) ?? only(ids);
  const isKnown = parts !== null;
  const component = kind !== null && id !== null ? { kind, id } : null;
  const isGone = isKnown && component !== null && !parts.some((part) => samePart(component, part));
  const property = {
    type: 'object',
    ...titled(PART_TITLE, isGone && parts.length > 0 ? PART_GONE(partLabel(component)) : note),
    required: ['kind', 'id'],
    properties: {
      kind: {
        type: 'string',
        ...titled({ en: 'Kind', de: 'Art' }),
        oneOf: choices(kinds, kindOf(config), kindLabel, isKnown),
        ...defaultTo(only(kinds)),
        refreshesSchema: true,
      },
      id: {
        type: 'integer',
        ...titled({ en: 'Which one', de: 'Welches' }),
        oneOf: kind === null ? [] : choices(ids, partIdOf(config), (part) => partLabel({ kind, id: part }), isKnown),
        ...defaultTo(only(ids)),
        refreshesSchema: true,
      },
    },
  };
  // What can be read depends on the part: nothing more is asked until there is one.
  return { property, component: isGone ? null : component };
}

function valueProperty(config: Config, offered: readonly string[], isKnown: boolean) {
  const saved = valueDefinition(config.value);
  const label = (key: string) => valueTitle(VALUES.find((value) => value.key === key) as ValueDefinition);
  const isGone = isKnown && saved !== null && !offered.includes(saved.key);
  const property = {
    type: 'string',
    ...titled(VALUE_TITLE, isGone ? VALUE_GONE(valueTitle(saved)) : undefined),
    oneOf: choices(offered, saved?.key ?? null, label, isKnown),
    refreshesSchema: true,
  };
  return { property, value: isGone ? null : saved };
}

const samePart = (component: Part['component'], { component: other }: Part) =>
  component.kind === other.kind && component.id === other.id;

interface CachedOffer {
  device: string;
  /** Counted from the answer: a device that is offline takes seconds to give none. */
  until: number;
  offer: Promise<Offer>;
}

@Injectable()
export class ShellyStateSchemaService {
  private readonly offers = new Map<number, CachedOffer>();
  /** The clock; replaceable in tests. */
  clock: () => number = () => Date.now();

  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyDeviceApiService) private readonly deviceApi: ShellyDeviceApiService,
  ) {}

  /** The node's config schema for what is selected so far (`dynamic`, refreshed on every selection). */
  async schema(
    kind: StateNodeKind,
    config: Config,
    purpose: PluginFlowNodeSchemaContext['purpose'],
  ): Promise<Record<string, unknown>> {
    const deviceId = deviceIdOf(config);
    if (purpose === 'preview') {
      // The canvas needs the device's name only; the device itself is not asked.
      const device = deviceId === null ? null : await this.registry.findById(deviceId);
      return { dynamic: true, type: 'object', properties: {}, preview: preview(kind, config, device) };
    }
    const devices = await this.registry.list();
    const device = devices.find((candidate) => candidate.id === deviceId) ?? null;
    const properties: Record<string, unknown> = {
      deviceId: {
        ...deviceProperty(
          devices.map(({ id, name, model }) => ({ id, name, model })),
          deviceId,
        ),
        // Not offered any more, like a part that is gone: another one has to be chosen before the settings can be saved.
        ...(deviceId !== null && !device ? titled(DEVICE_TITLE, DEVICE_GONE(deviceId)) : {}),
      },
    };
    const required = ['deviceId', 'component', 'value'];
    if (deviceId !== null) {
      const { parts, note } = device ? await this.offerOf(device) : { parts: null, note: PART_NOTES.deleted };
      const { property, component } = partProperty(config, { parts, note });
      properties.component = property;
      if (component) {
        const offered = parts?.find((part) => samePart(component, part))?.values ?? [];
        const { property: valueField, value } = valueProperty(config, offered, parts !== null);
        properties.value = valueField;
        if (kind === 'changed' && value) {
          const fields = startFields(config, value);
          Object.assign(properties, fields.properties);
          required.push(...fields.required);
        }
      }
    }
    if (kind === 'read') properties.failureBehavior = FAILURE_BEHAVIOR_PROPERTY;
    return { dynamic: true, type: 'object', required, properties, preview: preview(kind, config, device) };
  }

  /**
   * A node with a missing or invalid setting is refused, and so is one whose device is not in the registry or whose part
   * or value the device does not have. While the device cannot be read, the saved choice stands.
   */
  async validate(kind: StateNodeKind, config: Config, saving: PluginFlowNodeValidationContext): Promise<Errors> {
    const errors = settingErrors(kind, config);
    const deviceId = deviceIdOf(config);
    if (deviceId === null) return errors;
    const device = await this.registry.findById(deviceId);
    if (!device) return [{ field: 'deviceId', message: 'The Shelly device no longer exists.' }, ...errors];
    const component = componentOf(config);
    if (!component) return errors;
    // The host checks the nodes of a flow one after the other: each device is asked once, however long the others take.
    const key = `shelly-offer:${device.id}`;
    const offer = (saving.get(key) as Promise<Offer> | undefined) ?? this.offerOf(device);
    saving.set(key, offer);
    const { parts } = await offer;
    if (!parts) return errors;
    const part = parts.find((candidate) => samePart(component, candidate));
    if (!part) return [...errors, { field: 'component', message: 'The device does not have this part.' }];
    const value = valueDefinition(config.value);
    if (value && !part.values.includes(value.key)) {
      errors.push({ field: 'value', message: 'This part of the device does not offer this value.' });
    }
    return errors;
  }

  /** What the device offers now; its parts are null when it cannot be read. */
  private offerOf(device: ShellyDevice): Promise<Offer> {
    const key = JSON.stringify([device.ipAddress, device.generation, device.authState, device.adminPasswordState]);
    const now = this.clock();
    for (const [id, entry] of this.offers) if (entry.until <= now) this.offers.delete(id);
    const cached = this.offers.get(device.id);
    if (cached?.device === key) return cached.offer;
    const entry: CachedOffer = { device: key, until: Infinity, offer: this.readOffer(device) };
    void entry.offer.then(() => (entry.until = this.clock() + OFFER_CACHE_MS));
    this.offers.set(device.id, entry);
    return entry.offer;
  }

  /** Never rejects. */
  private async readOffer(device: ShellyDevice): Promise<Offer> {
    const { generation } = device;
    if (generation === null) return { parts: null, note: PART_NOTES.generation };
    try {
      const status = await this.credentials.callDevice({ ...device, generation }, (target) =>
        this.deviceApi.getStatus(target, { timeoutMs: EDITOR_STATUS_TIMEOUT_MS }),
      );
      const parts = partsOf(generation, status);
      return { parts, note: parts.length === 0 ? PART_NOTES.nothing : PART_NOTES.default };
    } catch (error) {
      const needsPassword = error instanceof AdminPasswordUnavailableException;
      return { parts: null, note: needsPassword ? PART_NOTES.password : PART_NOTES.unreadable };
    }
  }
}

/** What is wrong with the settings themselves, whatever the device has. */
function settingErrors(kind: StateNodeKind, config: Config): Errors {
  const errors: Errors = [];
  if (deviceIdOf(config) === null) errors.push({ field: 'deviceId', message: 'Select a Shelly device.' });
  if (!componentOf(config)) errors.push({ field: 'component', message: 'Select a part of the device.' });
  const value = valueDefinition(config.value);
  if (!value) errors.push({ field: 'value', message: 'Select a value.' });
  if (kind === 'changed') return value ? [...errors, ...startErrors(config, value)] : errors;
  const { failureBehavior } = config;
  if (failureBehavior !== undefined && !FAILURE_BEHAVIORS.some((behavior) => behavior === failureBehavior)) {
    errors.push({ field: 'failureBehavior', message: 'Select what happens on a failure.' });
  }
  return errors;
}

/** At most four rows: which device, which part, what of it, and when. */
function preview(kind: StateNodeKind, config: Config, device: ShellyDevice | null): PluginFlowNodePreviewRow[] {
  const deviceId = deviceIdOf(config);
  const component = componentOf(config);
  const value = valueDefinition(config.value);
  const rows = [
    deviceRow(device?.name ?? (deviceId === null ? null : `#${deviceId}`)),
    previewRow(PART_TITLE, component ? partLabel(component) : NOT_SELECTED),
    previewRow(VALUE_TITLE, value ? value.label : NOT_SELECTED),
  ];
  return kind === 'changed' ? [...rows, previewRow(START_WHEN_TITLE, startText(config, value))] : rows;
}
