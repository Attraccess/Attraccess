import { useCallback, useEffect, useState } from 'react';
import { listDevices, type ShellyDevice } from '../api';

/**
 * The plugin's own record of a device. The host names a Shelly by its hardware ID; the plugin's endpoints take the
 * numeric ID of this record, which the list of devices maps to.
 */
export function useShellyDevice(hardwareId: string) {
  const [device, setDevice] = useState<ShellyDevice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const devices = await listDevices();
      setDevice(devices.find((candidate) => candidate.hardwareId === hardwareId) ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [hardwareId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { device, loading, error, reload };
}
