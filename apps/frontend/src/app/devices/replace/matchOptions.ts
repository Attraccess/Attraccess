// What of a Zigbee device can stand for a value, an action or an event of an MQTT device.
import type { DevicePartDto, UsedByFlowsDto } from '@attraccess/react-query-client';
import type { KeyMatch, SupportedLanguage } from './types';

export interface MatchOption {
  id: string;
  label: string;
  match: KeyMatch;
}

const idOf = ({ part, key, filters }: KeyMatch): string => JSON.stringify([part, key, filters ?? {}]);

export function matchOptions(
  kind: UsedByFlowsDto['kind'],
  parts: readonly DevicePartDto[],
  language: SupportedLanguage,
): MatchOption[] {
  return parts.flatMap((part) => {
    const prefix = parts.length > 1 ? `${part.name[language]} · ` : '';
    const option = (label: string, match: KeyMatch) => ({ id: idOf(match), label: `${prefix}${label}`, match });
    if (kind === 'states')
      return part.states.map(({ key, name, unit }) =>
        option(unit ? `${name[language]} · ${unit}` : name[language], { part: part.key, key }),
      );
    if (kind === 'actions') return part.actions.map(({ key, name }) => option(name[language], { part: part.key, key }));
    return part.events.flatMap(({ key, name, filters }) => [
      option(name[language], { part: part.key, key }),
      // One kind of an event, such as a double press.
      ...(filters ?? []).flatMap((filter) =>
        (filter.options ?? []).map(({ value, name: kindName }) =>
          option(`${name[language]}: ${kindName[language]}`, {
            part: part.key,
            key,
            filters: { [filter.key]: value },
          }),
        ),
      ),
    ]);
  });
}

export const usedId = ({ kind, key }: Pick<UsedByFlowsDto, 'kind' | 'key'>): string => `${kind} ${key}`;

/** Chosen for something that nothing on the Zigbee device stands for: its flows stay. */
export const NO_MATCH = 'none';

/** What was chosen, or else what the server suggests. */
export function chosenOption(
  used: UsedByFlowsDto,
  options: readonly MatchOption[],
  chosen: Readonly<Record<string, string>>,
): MatchOption | undefined {
  const suggested = used.suggestion as unknown as KeyMatch | undefined;
  const id = chosen[usedId(used)] ?? (suggested && idOf(suggested));
  return options.find((option) => option.id === id);
}

/** The one setting of an action under the name the other one has for it. */
function argumentNames(
  key: string,
  match: KeyMatch,
  from: readonly DevicePartDto[],
  to: readonly DevicePartDto[],
): Record<string, string> | undefined {
  const names = (parts: readonly DevicePartDto[], part: string | undefined, action: string) =>
    parts
      .filter((entry) => !part || entry.key === part)
      .flatMap(({ actions }) => actions)
      .find((entry) => entry.key === action)
      ?.arguments?.map((argument) => argument.key) ?? [];
  const before = names(from, undefined, key);
  const after = names(to, match.part, match.key);
  if (before.length !== 1 || after.length !== 1 || before[0] === after[0]) return undefined;
  return { [before[0] as string]: after[0] as string };
}

/** By kind and key; null where nothing is matched. */
type Matches = Record<string, Record<string, KeyMatch | null>>;

/** The matches of the request, from the rows as they are now. */
export function matchesOf(
  used: readonly UsedByFlowsDto[],
  chosen: Readonly<Record<string, string>>,
  from: readonly DevicePartDto[],
  to: readonly DevicePartDto[],
  language: SupportedLanguage,
): Matches {
  const matches: Matches = {};
  for (const entry of used) {
    const option = chosenOption(entry, matchOptions(entry.kind, to, language), chosen);
    if (!option) {
      // Said and not left out: the server would take what has the same key.
      (matches[entry.kind] ??= {})[entry.key] = null;
      continue;
    }
    const suggested = entry.suggestion as unknown as KeyMatch | undefined;
    const names =
      entry.kind !== 'actions'
        ? undefined
        : suggested && idOf(suggested) === option.id
          ? suggested.arguments
          : argumentNames(entry.key, option.match, from, to);
    (matches[entry.kind] ??= {})[entry.key] = { ...option.match, ...(names ? { arguments: names } : {}) };
  }
  return matches;
}
