import type { DeviceFlowNodeDto, DevicePartDto } from '@attraccess/react-query-client';
import { MAIN_PART } from '../shared/deviceValueName';

/** What a flow node uses of a device, by name and part. The key stands in for what the device no longer has. */
export function usedThingName(
  { parts: partKeys, state, event, action }: Pick<DeviceFlowNodeDto, 'parts' | 'state' | 'event' | 'action'>,
  parts: readonly DevicePartDto[],
  language: 'en' | 'de',
): string | null {
  const key = state ?? event ?? action;
  if (key === null) return null;
  const list = state === null ? (event === null ? 'actions' : 'events') : 'states';
  const usedParts = parts.filter((part) => partKeys.includes(part.key));
  const used = usedParts
    .flatMap((part): { key: string; name: { en: string; de: string } }[] => part[list])
    .find((item) => item.key === key);
  const name = used?.name[language] ?? key;
  // The main part is the device itself, and a part can be called like the one thing it has.
  const partNames = usedParts.filter((part) => part.key !== MAIN_PART).map((part) => part.name[language]);
  const said = partNames.filter((partName) => partName !== name);
  return said.length > 0 ? `${said.join(' + ')}: ${name}` : name;
}
