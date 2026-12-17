import { useCallback, useEffect, useState } from 'react';
import { listDevices, listFirmware, type FirmwareOverviewEntry, type ShellyDevice } from '../api';

/**
 * Every registered device with its firmware state. Firmware checks talk to every device (and, on Gen2+, to the Shelly
 * update server), so they run after the list rather than holding it hostage; a failure only degrades the firmware.
 */
export function useFirmwareOverview() {
  const [devices, setDevices] = useState<ShellyDevice[]>([]);
  const [firmware, setFirmware] = useState<Record<number, FirmwareOverviewEntry>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await listDevices();
      setDevices(next);
      setError(null);
      // The list is there; the firmware checks may take as long as the slowest device needs to answer.
      setLoading(false);
      try {
        const entries = await listFirmware();
        setFirmware(Object.fromEntries(entries.map((entry) => [entry.deviceId, entry])));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setFirmware(
          Object.fromEntries(next.map((device) => [device.id, { deviceId: device.id, status: null, error: message }])),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { devices, firmware, loading, error };
}
