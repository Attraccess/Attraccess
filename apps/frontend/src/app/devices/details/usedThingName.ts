import type { DeviceFlowNodeDto, DevicePartDto } from '@attraccess/react-query-client';

/** What a flow node uses of a device, by name. The key stands in for what the device no longer has. */
export function usedThingName(
  { parts: partKeys, state, event, action }: Pick<DeviceFlowNodeDto, 'parts' | 'state' | 'event' | 'action'>,
  parts: readonly DevicePartDto[],
  language: 'en' | 'de',
): string | null {
  const key = state ?? event ?? action;
  if (key === null) return null;
  const list = state === null ? (event === null ? 'actions' : 'events') : 'states';
  const used = parts
    .filter((part) => partKeys.length === 0 || partKeys.includes(part.key))
    .flatMap((part): { key: string; name: { en: string; de: string } }[] => part[list])
    .find((item) => item.key === key);
  return used?.name[language] ?? key;
}
