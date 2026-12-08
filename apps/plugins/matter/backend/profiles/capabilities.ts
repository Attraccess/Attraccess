// Matched profiles as the API returns them, and their normalized capability state. Pure: the caller reads the rows.
import {
  testedStatus,
  type AttributeSource,
  type CapabilityState,
  type CapabilityValueState,
  type CounterEvent,
  type Freshness,
  type MatchedProfileView,
  type ValueQuality,
} from '../../shared/profiles';
import type { HealthState } from '../../shared/devices';
import { featureNames, type ClusterName, type ValueDefinition } from '../../shared/profiles';
import { commandAvailability } from './commands';
import type { MatchedValue, ProfileMatch } from './matching';
import { normalizerFor, type EndpointActivity, type NormalizeContext, type Normalized } from './normalize';
import { unknown } from './normalize/values';

/** A state entry of the live read, with the counter event of a cumulative energy counter. */
export type StateEntryInput = {
  stateKey: string;
  reported: { value: unknown; observedAt: string | null; source: string | null; quality: ValueQuality | null };
  freshness: Freshness;
  fault: { code: string; message: string; at: string } | null;
  uncertainActuation: boolean;
  counterEvent?: CounterEvent | null;
};

export type CapabilityContext = {
  vendorId: number | null;
  productId: number | null;
  health: { state: HealthState; since: string | null } | null;
  /** A bridged endpoint's Bridged Device Basic Information `Reachable`, when reported; gates its commands. */
  endpointReachable?: boolean | null;
  /** Lock events and battery replacements the plugin observed on the endpoint. */
  activity?: EndpointActivity | null;
};

/** The state key of a bridged endpoint's own Reachable attribute. */
export const BRIDGED_REACHABLE_STATE_KEY = 'bridgedDeviceBasicInformation.reachable';

/** A reported Reachable value: `true`/`false`, or null when nothing (or something unreadable) was reported. */
export const reachableFrom = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** The state key of an attribute: `<cluster>.<attribute>`, like `stateKeyFor`. */
export const stateKeyOf = (source: AttributeSource): string => `${source.cluster}.${source.attribute}`;

export function matchedProfileView(
  match: ProfileMatch,
  context: CapabilityContext,
  entries: ReadonlyMap<string, StateEntryInput> = new Map(),
): MatchedProfileView {
  const { definition } = match;
  const node = {
    healthState: context.health?.state ?? null,
    endpointReachable: context.endpointReachable ?? null,
  };
  return {
    key: definition.key,
    group: definition.group,
    labelKey: definition.labelKey,
    variant: match.variant?.key ?? null,
    variantLabelKey: match.variant?.labelKey ?? null,
    support: match.support,
    tested: testedStatus(context.vendorId, context.productId, definition.key),
    missing: match.missing,
    safetyClass: definition.safetyClass,
    warning: definition.warning ?? null,
    commands: definition.commands.map((command) =>
      commandAvailability(command, match.servers, node, definition, (key) => readingOf(entryOf(match, entries, key))),
    ),
  };
}

/** The reported value of an entry, `undefined` when nothing was ever reported. */
const readingOf = (entry: StateEntryInput | undefined): unknown =>
  entry && entry.reported.observedAt !== null ? entry.reported.value : undefined;

function entryOf(match: ProfileMatch, entries: ReadonlyMap<string, StateEntryInput>, valueKey: string) {
  const source = match.values.find((candidate) => candidate.definition.key === valueKey)?.source;
  return source ? entries.get(stateKeyOf(source)) : undefined;
}

/** The feature bits of one of the endpoint's server clusters. */
const featuresOf = (match: ProfileMatch) => (cluster: ClusterName) =>
  featureNames(cluster, match.servers.get(cluster)?.featureMap ?? null);

/** Whether a shown value is one of the manifest's alarm (or attention) values. */
const flagged = (list: ValueDefinition['alarm'], value: Normalized['value']) =>
  (typeof value === 'string' || typeof value === 'boolean') && (list ?? []).includes(value);

function normalizeValue(
  match: ProfileMatch,
  value: MatchedValue,
  entries: ReadonlyMap<string, StateEntryInput>,
  context: NormalizeContext,
): Normalized {
  const raw = readingOf(entryOf(match, entries, value.definition.key));
  const normalize = normalizerFor(match.definition, value.definition);
  const normalized = normalize(raw, (key) => readingOf(entryOf(match, entries, key)), {
    ...context,
    features: featuresOf(match),
  });
  // An attribute the device does not list is unsupported, unless the value has another source (reachability falls
  // back to node health when the optional Reachable attribute is absent).
  if (raw === undefined && !value.listed && normalized.unknownReason === 'not_reported') {
    return unknown('unsupported_feature');
  }
  return normalized;
}

/**
 * Derived values (health, a feature) are current whenever the node's health is known; one observed on its own (the
 * lock's last change) carries its own time.
 */
function derivedTiming(
  context: CapabilityContext,
  normalized: Normalized,
): Pick<CapabilityValueState, 'freshness' | 'observedAt'> {
  const known = context.health !== null && context.health.state !== 'unknown';
  const observedAt = normalized.observedAt !== undefined ? normalized.observedAt : (context.health?.since ?? null);
  return { freshness: known ? 'fresh' : 'unknown', observedAt };
}

function provenance(value: MatchedValue, entry: StateEntryInput | undefined): CapabilityValueState['raw'] {
  if (!value.source || value.clusterId === null || value.attributeId === null) return null;
  return {
    clusterId: value.clusterId,
    attributeId: value.attributeId,
    stateKey: stateKeyOf(value.source),
    value: entry ? entry.reported.value : null,
    source: entry?.reported.source ?? null,
  };
}

function valueState(
  match: ProfileMatch,
  value: MatchedValue,
  entries: ReadonlyMap<string, StateEntryInput>,
  context: CapabilityContext & NormalizeContext,
): CapabilityValueState {
  const { definition } = value;
  const entry = value.source ? entries.get(stateKeyOf(value.source)) : undefined;
  const normalized = normalizeValue(match, value, entries, context);
  const state: CapabilityValueState = {
    key: definition.key,
    labelKey: definition.labelKey,
    value: normalized.value,
    unit: normalized.unit !== undefined ? normalized.unit : definition.unit,
    unknownReason: normalized.unknownReason,
    quality: entry?.reported.quality ?? null,
    freshness: entry?.freshness ?? 'unknown',
    observedAt: entry?.reported.observedAt ?? null,
    constraints: normalized.constraints ?? definition.constraints ?? null,
    fault: entry?.fault ?? null,
    uncertainActuation: entry?.uncertainActuation ?? false,
    alarm: flagged(definition.alarm, normalized.value),
    attention: flagged(definition.attention, normalized.value),
    raw: provenance(value, entry),
    ...(value.source ? {} : derivedTiming(context, normalized)),
  };
  if (definition.kind) {
    state.kind = definition.kind;
    state.period = normalized.period ?? null;
    if (definition.kind === 'cumulative') state.counterEvent = entry?.counterEvent ?? null;
  }
  return state;
}

/** Every matched profile with its normalized values, in the order of `matches` (catalogue precedence). */
export function capabilityStates(
  matches: readonly ProfileMatch[],
  entries: readonly StateEntryInput[],
  context: CapabilityContext,
): CapabilityState[] {
  const byKey = new Map(entries.map((entry) => [entry.stateKey, entry]));
  const endpointReachable =
    context.endpointReachable ?? reachableFrom(readingOf(byKey.get(BRIDGED_REACHABLE_STATE_KEY)));
  const normalizeContext = {
    ...context,
    endpointReachable,
    qualities: entries.map((entry) => entry.reported.quality),
  };
  return matches.map((match) => ({
    ...matchedProfileView(match, normalizeContext, byKey),
    primaryValue: match.definition.primaryValue,
    values: match.values
      .filter((value) => value.definition.role !== 'constraint')
      .map((value) => valueState(match, value, byKey, normalizeContext)),
  }));
}
