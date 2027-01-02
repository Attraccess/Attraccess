import type { DeviceKindUi } from '@attraccess/plugins-frontend-sdk';
import { useMemo } from 'react';
import { compareProviders } from '../shared/providerOrder';
import { useDeviceUiAuth } from '../ui/useDeviceUiAuth';
import { useDeviceUis, type DeviceUiEntry } from '../ui/useDeviceUis';

export interface DeviceKindEntry {
  kind: DeviceKindUi;
  owner: DeviceUiEntry;
}

const nameOf = ({ ui: { provider, providerName } }: DeviceUiEntry) => ({ provider, name: providerName ?? provider });
const byProvider = (a: DeviceUiEntry, b: DeviceUiEntry) => compareProviders(nameOf(a), nameOf(b));

/** Every kind of device the person may add, one per entry, in the order of the provider filter. */
export function useDeviceKinds(): DeviceKindEntry[] {
  const uis = useDeviceUis();
  const auth = useDeviceUiAuth();
  return useMemo(
    () =>
      [...uis].sort(byProvider).flatMap((owner) =>
        owner.ui.kinds
          .filter((kind) => {
            try {
              return kind.isVisible?.(auth) ?? true;
            } catch (error) {
              console.error(`Attraccess Plugin System: isVisible() of the device kind "${kind.provider}" threw`, error);
              return false;
            }
          })
          .map((kind) => ({ kind, owner })),
      ),
    [uis, auth],
  );
}

/** Whether the search words are all found in the kind's name, description or keywords. */
export function matchesDeviceKind({ kind }: DeviceKindEntry, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [kind.name, kind.description, ...(kind.keywords ?? [])].join(' ').toLowerCase();
  return words.every((word) => haystack.includes(word));
}
