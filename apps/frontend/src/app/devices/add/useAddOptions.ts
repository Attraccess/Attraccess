import type { DeviceAddOption } from '@attraccess/plugins-frontend-sdk';
import { useMemo } from 'react';
import { useDeviceUiAuth, useDeviceUis, type DeviceUiEntry } from '../ui/useDeviceUis';

export interface AddOptionEntry {
  provider: string;
  providerName: string;
  option: DeviceAddOption;
  owner: DeviceUiEntry;
}

/** Every "Add device" option of every provider the person may use, in the order the plugins gave them. */
export function useAddOptions(): AddOptionEntry[] {
  const uis = useDeviceUis();
  const auth = useDeviceUiAuth();
  return useMemo(
    () =>
      uis.flatMap((owner) =>
        (owner.ui.addOptions ?? [])
          .filter((option) => {
            try {
              return option.isVisible?.(auth) ?? true;
            } catch (error) {
              console.error(`Attraccess Plugin System: isVisible() of the add option "${option.key}" threw`, error);
              return false;
            }
          })
          .map((option) => ({
            provider: owner.ui.provider,
            providerName: owner.ui.providerName ?? owner.ui.provider,
            option,
            owner,
          })),
      ),
    [uis, auth],
  );
}

/** Whether the search words are all found in the option's title, description, keywords or provider name. */
export function matchesAddOption({ option, providerName }: AddOptionEntry, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [option.title, option.description, providerName, ...(option.keywords ?? [])].join(' ').toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** The options grouped by provider, in order of first appearance. */
export function groupAddOptions(entries: readonly AddOptionEntry[]) {
  const groups = new Map<string, { provider: string; providerName: string; entries: AddOptionEntry[] }>();
  for (const entry of entries) {
    const group = groups.get(entry.provider) ?? {
      provider: entry.provider,
      providerName: entry.providerName,
      entries: [],
    };
    group.entries.push(entry);
    groups.set(entry.provider, group);
  }
  return [...groups.values()];
}
