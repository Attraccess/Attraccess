import { useEffect, useState } from 'react';
import { getMqttProvisioning } from '../../api';

export type ProvisioningAvailability =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'available'; providerName: string | null }
  | { status: 'unavailable' };

/** Whether Attraccess can create broker users on the selected MQTT server; `none` without a selection. */
export function useProvisioningAvailability(serverId: number | null): ProvisioningAvailability {
  const [availability, setAvailability] = useState<ProvisioningAvailability>({ status: 'none' });

  useEffect(() => {
    if (serverId === null) {
      setAvailability({ status: 'none' });
      return;
    }
    let cancelled = false;
    setAvailability({ status: 'loading' });
    getMqttProvisioning(serverId)
      .then((result) => {
        if (cancelled) return;
        setAvailability(
          result.available ? { status: 'available', providerName: result.providerName } : { status: 'unavailable' },
        );
      })
      .catch(() => !cancelled && setAvailability({ status: 'unavailable' }));
    return () => {
      cancelled = true;
    };
  }, [serverId]);

  return availability;
}
