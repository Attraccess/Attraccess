// The settings of the event, state changed, read, wait and health nodes: device, part, value and what the node needs to
// know about it, each choice narrowing the next. Built from what the device offers; nobody ever types a protocol ID.
import type {
  PluginFlowNodePreviewRow,
  PluginFlowNodeSchemaContext,
  PluginFlowNodeValidationError,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import {
  LOCK_EVENT_DEFINITIONS,
  localized,
  lockEventRef,
  valueTitle,
  type LockEventDefinition,
  type Unit,
} from '../../shared/profiles';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterEndpointStateService } from '../devices/state.service';
import {
  DEVICE,
  DEVICE_GONE,
  described,
  deviceChoices,
  deviceProperty,
  failureBehaviorError,
  failureBehaviorProperty,
  hasLeft,
  NOT_SELECTED,
  previewRow,
  sameText,
  titled,
  titleOf,
  type Text,
} from './common-fields';
import { DeviceModel } from './device-model';
import {
  defaultPart,
  endpointIdOf,
  eventPartsOf,
  isComputed,
  nodeIdOf,
  PART_GONE,
  partProperty,
  partsOf,
  parseValueRef,
  VALUE_GONE,
  type OfferedValue,
  type Part,
  type ValueRef,
} from './offers';
import { eventOf, HEALTH_CHOICES, healthRuleOf, onlyOf, type Config, type HealthChoice } from './state-config';
import {
  CONDITION_TITLE,
  START_WHEN_TITLE,
  startErrors,
  startFields,
  startText,
  timeoutErrors,
  timeoutProperty,
  waitErrors,
  waitFields,
  waitText,
} from './state-fields';

export type MatterNodeKind = 'event' | 'changed' | 'read' | 'wait' | 'health';
type Purpose = PluginFlowNodeSchemaContext['purpose'];
type Schema = Record<string, unknown>;
type Errors = PluginFlowNodeValidationError[];
type Draft = { properties: Record<string, unknown>; required: string[] };

const PART_TITLE: Text = { en: 'Part', de: 'Teil' };
const VALUE_TITLE: Text = { en: 'Value', de: 'Wert' };
const EVENT_TITLE: Text = { en: 'Event', de: 'Ereignis' };
const READ_FROM_TITLE: Text = { en: 'Read from', de: 'Lesen von' };
const READ_FROM = {
  device: { en: 'Device, now', de: 'Gerät, jetzt' },
  last: { en: 'Last reported value', de: 'Zuletzt gemeldeter Wert' },
} as const;
const ANY: Text = { en: 'Any', de: 'Beliebig' };

const PART_TEXTS = {
  state: {
    description: {
      en: 'The part of the device the value belongs to.',
      de: 'Das Teil des Geräts, zu dem der Wert gehört.',
    },
    none: { en: 'This device has no part with such values.', de: 'Dieses Gerät hat kein Teil mit solchen Werten.' },
  },
  event: {
    description: { en: 'The door lock that sends the event.', de: 'Das Türschloss, das das Ereignis sendet.' },
    none: {
      en: 'This device sends no events that can start a flow. Only door locks do.',
      de: 'Dieses Gerät sendet keine Ereignisse, die einen Flow starten können. Das tun nur Türschlösser.',
    },
  },
};

const textOf = (text: ReturnType<typeof localized>): Text => ({ en: text.title, de: text.translations.de.title });

/** The parts of a device the node can use. */
const offeredParts = (kind: Exclude<MatterNodeKind, 'health'>, live: LiveNode): Part[] =>
  kind === 'event' ? eventPartsOf(live.node) : partsOf(live.node, kind);

@Injectable()
export class MatterStateSchemaService {
  constructor(
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'list' | 'node'>,
    @Inject(MatterEndpointStateService) private readonly states: Pick<MatterEndpointStateService, 'snapshot' | 'view'>,
  ) {}

  /** The node's config schema for what is selected so far (`dynamic`, refreshed on every selection). */
  async schema(kind: MatterNodeKind, config: Config, purpose: Purpose): Promise<Schema> {
    const nodeId = nodeIdOf(config);
    if (purpose === 'preview') {
      // The canvas needs the chosen device's names only: one node, not the whole list.
      const live = nodeId ? await this.reads.node(nodeId).catch(() => null) : null;
      return { dynamic: true, type: 'object', properties: {}, preview: preview(kind, config, live, null) };
    }
    const devices = await deviceChoices(this.reads);
    const live = nodeId && !devices.unavailable ? await this.reads.node(nodeId).catch(() => null) : null;
    const draft: Draft = { properties: { nodeId: deviceProperty(devices) }, required: ['nodeId'] };
    if (kind === 'health') addHealthFields(draft, config);
    else {
      draft.required.push('endpointId', kind === 'event' ? 'event' : 'value');
      if (live) await this.addPart(kind, draft, config, live);
    }
    if (kind === 'wait') draft.properties.timeout = timeoutProperty();
    if (kind === 'wait' || kind === 'read') draft.properties.failureBehavior = failureBehaviorProperty();
    const name = devices.nodes.find((node) => node.nodeId === nodeId)?.title ?? null;
    return { dynamic: true, type: 'object', ...draft, preview: preview(kind, config, live, name) };
  }

  private async addPart(kind: Exclude<MatterNodeKind, 'health'>, draft: Draft, config: Config, live: LiveNode) {
    const parts = offeredParts(kind, live);
    const texts = kind === 'event' ? PART_TEXTS.event : PART_TEXTS.state;
    if (parts.length === 0) {
      // Said at the device, the choice to change: there is no part to choose.
      Object.assign(draft.properties.nodeId as object, described(DEVICE, texts.none));
      return;
    }
    draft.properties.endpointId = partProperty(parts, texts.description);
    // The editor fills in a preselected part without asking for the schema again: count it as chosen, so its values
    // show at once.
    const endpointId = endpointIdOf(config) ?? defaultPart(parts)?.endpointId;
    const part = parts.find((candidate) => candidate.endpointId === endpointId);
    if (!part) return;
    if (kind === 'event') return addEventFields(draft, config);
    const units = await this.unitsOf(live, part);
    draft.properties.value = {
      type: 'string',
      ...titled(VALUE_TITLE),
      oneOf: part.values.map((offered) => ({
        const: offered.ref,
        ...valueTitle(offered.profile, offered.value, units.get(offered.ref) ?? offered.value.unit),
      })),
      refreshesSchema: true,
    };
    const offered = part.values.find(({ ref }) => ref === config.value);
    if (offered) addValueFields(kind, draft, config, offered, units.get(offered.ref) ?? offered.value.unit);
  }

  /** The units only the device knows (a concentration's); the catalogue's while the sidecar cannot say. */
  private async unitsOf(live: LiveNode, part: Part): Promise<Map<string, Unit | null>> {
    const open = part.values.filter(({ value }) => value.unitFrom !== undefined);
    if (open.length === 0) return new Map();
    try {
      const model = new DeviceModel(this.states, live, await this.states.snapshot(live), '');
      return new Map(open.map(({ ref }) => [ref, model.reading(part.endpointId, ref)?.unit ?? null]));
    } catch {
      return new Map();
    }
  }

  /**
   * A node with a missing or invalid setting is refused, and so is one whose device, part or value is gone. While the
   * sidecar cannot be asked, the saved choice stands.
   */
  async validate(kind: MatterNodeKind, config: Config): Promise<Errors> {
    const errors = settingErrors(kind, config);
    const nodeId = nodeIdOf(config);
    if (!nodeId) return errors;
    let live: LiveNode;
    try {
      live = await this.reads.node(nodeId);
    } catch (error) {
      return hasLeft(error) ? [{ field: 'nodeId', message: DEVICE_GONE }, ...errors] : errors;
    }
    if (kind === 'health') return errors;
    const endpointId = endpointIdOf(config);
    if (endpointId === null) return errors;
    const part = offeredParts(kind, live).find((candidate) => candidate.endpointId === endpointId);
    if (!part) {
      const exists = live.node.endpoints.some((endpoint) => endpoint.endpointId === endpointId);
      return [...errors, { field: 'endpointId', message: exists ? PART_OFFERS_NOTHING[kind] : PART_GONE }];
    }
    if (kind !== 'event' && parseValueRef(config.value) && !part.values.some(({ ref }) => ref === config.value)) {
      errors.push({ field: 'value', message: VALUE_GONE });
    }
    return errors;
  }
}

const PART_OFFERS_NOTHING: Record<Exclude<MatterNodeKind, 'health'>, string> = {
  event: 'This part of the device sends no events that can start a flow.',
  changed: 'This part of the device offers no values.',
  read: 'This part of the device offers no values.',
  wait: 'This part of the device offers no values.',
};

// --- fields ----------------------------------------------------------------------------------------

function addValueFields(
  kind: 'changed' | 'read' | 'wait',
  draft: Draft,
  config: Config,
  offered: OfferedValue,
  unit: Unit | null,
): void {
  if (kind === 'read') {
    // A computed value is the plugin's own: there is nothing to ask the device for.
    if (!isComputed(offered.value)) draft.properties.readFrom = readFromProperty();
    return;
  }
  const fields = kind === 'changed' ? startFields(config, offered, unit) : waitFields(config, offered, unit);
  Object.assign(draft.properties, fields.properties);
  draft.required.push(...fields.required);
}

const readFromProperty = () => ({
  type: 'string',
  ...described(READ_FROM_TITLE, {
    en: 'Device, now: asks the device, for at most 5 seconds; without an answer the node continues on unavailable. Use it for billing. Last reported value: what Attraccess already knows, also for battery devices that sleep.',
    de: 'Gerät, jetzt: fragt das Gerät, höchstens 5 Sekunden lang; ohne Antwort geht es am Ausgang unavailable weiter. Für die Abrechnung nutzen. Zuletzt gemeldeter Wert: was Attraccess schon weiß, auch für schlafende Batteriegeräte.',
  }),
  oneOf: [
    { const: 'device', ...titled(READ_FROM.device) },
    { const: 'last', ...titled(READ_FROM.last) },
  ],
  default: 'device',
});

function addEventFields(draft: Draft, config: Config): void {
  draft.properties.event = {
    type: 'string',
    ...titled(EVENT_TITLE),
    oneOf: LOCK_EVENT_DEFINITIONS.map((definition) => ({
      const: lockEventRef(definition),
      ...localized(definition.labelKey),
    })),
    refreshesSchema: true,
  };
  const event = eventOf(config);
  if (event?.filter) {
    const { titleKey, options, optionKey } = event.filter;
    draft.properties.only = {
      type: 'string',
      ...localized(titleKey),
      oneOf: [
        { const: 'any', ...titled(ANY) },
        ...options.map((option) => ({ const: option, ...localized(optionKey(option)) })),
      ],
      default: 'any',
    };
  }
  draft.properties.includeMissed = {
    type: 'boolean',
    default: false,
    ...described(
      {
        en: 'Also start for events missed while disconnected',
        de: 'Auch bei Ereignissen starten, die während einer Trennung verpasst wurden',
      },
      {
        en: 'Starts the flow once for every event that happened while Attraccess could not hear the device, possibly much later.',
        de: 'Startet den Flow einmal für jedes Ereignis, das geschah, während Attraccess das Gerät nicht hören konnte, möglicherweise viel später.',
      },
    ),
  };
}

const healthText = (state: HealthChoice) => localized(`profiles.enum.${state}`);
const ANY_CHANGE: Text = { en: 'Any change', de: 'Jede Änderung' };

function addHealthFields(draft: Draft, config: Config): void {
  draft.properties.startWhen = {
    type: 'string',
    ...titled(START_WHEN_TITLE),
    oneOf: [
      { const: 'any', ...titled(ANY_CHANGE) },
      { const: 'becomes', ...titled({ en: 'Becomes one of', de: 'Wechselt zu einem von' }) },
    ],
    default: 'any',
    refreshesSchema: true,
  };
  draft.required.push('startWhen');
  if (config.startWhen !== 'becomes') return;
  draft.properties.states = {
    type: 'array',
    ...titled({ en: 'States', de: 'Zustände' }),
    minItems: 1,
    uniqueItems: true,
    items: {
      type: 'string',
      ...titled({ en: 'State', de: 'Zustand' }),
      oneOf: HEALTH_CHOICES.map((state) => ({ const: state, ...healthText(state) })),
    },
  };
  draft.required.push('states');
}

// --- validation ------------------------------------------------------------------------------------

function eventErrors(config: Config): Errors {
  const event = eventOf(config);
  if (!event) return [{ field: 'event', message: 'Select an event.' }];
  return onlyOf(config, event) === null ? [{ field: 'only', message: 'Select one of the choices.' }] : [];
}

function healthErrors(config: Config): Errors {
  if (healthRuleOf(config)) return [];
  return config.startWhen === 'becomes'
    ? [{ field: 'states', message: 'Select at least one state.' }]
    : [{ field: 'startWhen', message: 'Select what starts the flow.' }];
}

function valueErrors(kind: 'changed' | 'read' | 'wait', config: Config): Errors {
  const offered = parseValueRef(config.value);
  if (!offered) return [{ field: 'value', message: 'Select a value.' }];
  if (kind === 'changed') return startErrors(config, offered);
  if (kind === 'wait') return waitErrors(config, offered);
  return config.readFrom === undefined || config.readFrom === 'device' || config.readFrom === 'last'
    ? []
    : [{ field: 'readFrom', message: 'Select where to read the value from.' }];
}

/** What is wrong with the settings themselves, whatever the device offers. */
function settingErrors(kind: MatterNodeKind, config: Config): Errors {
  const errors: Errors = nodeIdOf(config) ? [] : [{ field: 'nodeId', message: 'Select a Matter device.' }];
  if (kind === 'health') return [...errors, ...healthErrors(config)];
  if (endpointIdOf(config) === null) errors.push({ field: 'endpointId', message: 'Select a part.' });
  if (kind === 'event') return [...errors, ...eventErrors(config)];
  errors.push(...valueErrors(kind, config));
  if (kind === 'wait') errors.push(...timeoutErrors(config));
  return kind === 'changed' ? errors : [...errors, ...failureBehaviorError(config)];
}

// --- canvas preview --------------------------------------------------------------------------------

function partText(kind: Exclude<MatterNodeKind, 'health'>, config: Config, live: LiveNode | null): Text {
  const endpointId = endpointIdOf(config);
  if (endpointId === null) return NOT_SELECTED;
  const part = live && offeredParts(kind, live).find((candidate) => candidate.endpointId === endpointId);
  return part ? part.name : sameText(String(endpointId));
}

const refText = (offered: ValueRef | null): Text =>
  offered ? textOf(valueTitle(offered.profile, offered.value, null)) : NOT_SELECTED;

function onlyText(config: Config, event: LockEventDefinition | null): Text | null {
  if (!event?.filter) return null;
  const only = onlyOf(config, event);
  return only ? textOf(localized(event.filter.optionKey(only))) : ANY;
}

function healthPreview(config: Config): Text {
  const rule = healthRuleOf(config);
  if (!rule) return NOT_SELECTED;
  if (!rule.states) return ANY_CHANGE;
  const states = [...rule.states].map((state) => textOf(healthText(state as HealthChoice)));
  return { en: states.map((text) => text.en).join(', '), de: states.map((text) => text.de).join(', ') };
}

/** At most four rows: which device, which part, what of it, and when or how. */
function preview(
  kind: MatterNodeKind,
  config: Config,
  live: LiveNode | null,
  deviceName: string | null,
): PluginFlowNodePreviewRow[] {
  const nodeId = nodeIdOf(config);
  const name = (live && titleOf(live.node)) ?? deviceName ?? nodeId;
  const device = previewRow(DEVICE, name ? sameText(name) : NOT_SELECTED);
  if (kind === 'health') return [device, previewRow(START_WHEN_TITLE, healthPreview(config))];
  const part = previewRow(PART_TITLE, partText(kind, config, live));
  if (kind === 'event') {
    const event = eventOf(config);
    const only = onlyText(config, event);
    const rows = [device, part, previewRow(EVENT_TITLE, event ? textOf(localized(event.labelKey)) : NOT_SELECTED)];
    return only ? [...rows, previewRow(textOf(localized(event?.filter?.titleKey ?? '')), only)] : rows;
  }
  const offered = parseValueRef(config.value);
  const rows = [device, part, previewRow(VALUE_TITLE, refText(offered))];
  if (kind === 'changed') return [...rows, previewRow(START_WHEN_TITLE, startText(config, offered))];
  if (kind === 'wait') return [...rows, previewRow(CONDITION_TITLE, waitText(config, offered))];
  if (offered && isComputed(offered.value)) return rows;
  return [...rows, previewRow(READ_FROM_TITLE, config.readFrom === 'last' ? READ_FROM.last : READ_FROM.device)];
}
