// What a part of a device offers: the values of its endpoint as states, its door lock events and its profile commands.
import type { DeviceAction, DeviceEvent, DevicePart, DeviceState, DeviceText } from '@attraccess/plugins-backend-sdk';
import {
  featureNames,
  isProfileKey,
  localized,
  LOCK_EVENT_DEFINITIONS,
  lockEventRef,
  profileDefinition,
  UNIT_SYMBOL,
  type CapabilityState,
  type CommandAvailability,
  type CommandDefinition,
  type CommandUnavailableReason,
  type LockEventDefinition,
  type ProfileDefinition,
} from '../../shared/profiles';
import { executableOf } from '../commands/executable';
import type { SidecarEndpoint } from '../devices/live.service';
import { matchInputOf } from '../profiles/endpoint-input';
import { serverClusters, type ServerClusters } from '../profiles/matching';
import { describeArguments } from './describe-arguments';
import type { DeviceModel } from './device-model';
import { lastingStates } from './lasting-states';
import { isComputed, ownProfile, partName, valuesOf, type OfferedValue } from './offers';
import { choicesOf, ofProfile } from './value-text';

/** Seconds a command may take from sending to its result, for a profile with its own time to answer. */
export type CommandSeconds = (commandTimeoutMs: number | undefined) => number;

/** A command the device would take if it could be reached and worked is offered; one it does not have is not. */
const OFFERED_REASONS: ReadonlySet<CommandUnavailableReason | null> = new Set([
  null,
  'unreachable',
  'faulted',
] as const);

/** What a person is asked before such a command is tried on the device page. */
const GUARD_TEXTS: Record<NonNullable<CommandDefinition['confirmation']>, DeviceText> = {
  unlock: {
    en: 'This unlocks the door. Make sure nobody gets in who should not.',
    de: 'Das entriegelt die Tür. Stellen Sie sicher, dass niemand hineinkommt, der es nicht soll.',
  },
  unbolt: {
    en: 'This unbolts the door and lets it open. Make sure nobody gets in who should not.',
    de: 'Das zieht den Riegel zurück, die Tür lässt sich öffnen. Stellen Sie sicher, dass niemand hineinkommt, der es nicht soll.',
  },
  'power-on': {
    en: 'This switches the device on. Make sure that is safe where it is.',
    de: 'Das schaltet das Gerät ein. Stellen Sie sicher, dass das dort ungefährlich ist.',
  },
};

function stateOf({ ref, profile, value }: OfferedValue, capability: CapabilityState | undefined): DeviceState {
  const known = capability?.values.find(({ key }) => key === value.key);
  const unit = known?.unit ?? value.unit;
  const { min, max } = known?.constraints ?? value.constraints ?? {};
  const options = choicesOf(profile, value);
  return {
    key: ref,
    name: ofProfile(profile, value.labelKey),
    type: value.type === 'string' ? 'text' : value.type,
    unit: unit && UNIT_SYMBOL[unit],
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(options ? { options } : {}),
    ...(value.kind === 'cumulative' ? { cumulative: true } : {}),
    readable: !isComputed(value),
  };
}

const eventOf = (definition: LockEventDefinition): DeviceEvent => ({
  key: lockEventRef(definition),
  name: localized(definition.labelKey),
  ...(definition.filter
    ? {
        filters: [
          {
            key: definition.filter.field,
            name: localized(definition.filter.titleKey),
            type: 'choice' as const,
            options: definition.filter.options.map((value) => ({
              value,
              name: localized(definition.filter?.optionKey(value) ?? value),
            })),
          },
        ],
      }
    : {}),
  recoversMissed: true,
});

function actionOf(
  profile: ProfileDefinition,
  availability: CommandAvailability,
  servers: ServerClusters,
  seconds: CommandSeconds,
): DeviceAction | null {
  const command = profile.commands.find(({ id }) => id === availability.id);
  if (!command || !OFFERED_REASONS.has(availability.reason)) return null;
  const featureMap = servers.get(command.cluster)?.featureMap ?? null;
  const features = featureMap === null ? null : featureNames(command.cluster, featureMap);
  const executable = executableOf(profile, command, features);
  if (!executable) return null;
  return {
    key: `${profile.key}.${command.id}`,
    name: ofProfile(profile, command.labelKey),
    arguments: describeArguments(command, availability.arguments),
    timeoutSeconds: seconds(profile.commandTimeoutMs),
    confirms: executable.stateKey !== null,
    ...lastingStates(`${profile.key}.${command.id}`),
    ...(command.confirmation ? { guard: { text: GUARD_TEXTS[command.confirmation] } } : {}),
  };
}

function partOf(model: DeviceModel, endpoint: SidecarEndpoint, seconds: CommandSeconds): DevicePart | null {
  const values = valuesOf(endpoint);
  if (values.length === 0) return null;
  const servers = serverClusters(matchInputOf(endpoint).clusters);
  const capabilities = model.capabilities(endpoint.endpointId);
  const own = ownProfile(values);
  return {
    key: String(endpoint.endpointId),
    name: partName(endpoint, own),
    ...(own ? {} : { secondary: true }),
    states: values.map((offered) =>
      stateOf(
        offered,
        capabilities.find(({ key }) => key === offered.profile.key),
      ),
    ),
    events: servers.has('doorLock') ? LOCK_EVENT_DEFINITIONS.map(eventOf) : [],
    actions: capabilities.flatMap(({ key, commands }) =>
      isProfileKey(key)
        ? commands.flatMap((command) => actionOf(profileDefinition(key), command, servers, seconds) ?? [])
        : [],
    ),
  };
}

export const describeParts = (model: DeviceModel, seconds: CommandSeconds): DevicePart[] =>
  model.node.endpoints.flatMap((endpoint) => partOf(model, endpoint, seconds) ?? []);
