import { Button, StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Skeleton } from '@heroui/react';
import { RefreshCwIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDeviceInfo, type ShellyDevice, type ShellyDeviceInfo } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { DeviceInfoCards } from './DeviceInfoCards';

export function DiagnosticsPanel({
  device,
  onFailed,
}: {
  device: ShellyDevice;
  /** A failed load may have changed the device (e.g. its stored password was rejected): reload the list. */
  onFailed: () => void;
}) {
  const { t } = useShellyTranslations();
  const formatDateTime = useDateTimeFormatter({ showDate: false, showSeconds: true });
  const [info, setInfo] = useState<ShellyDeviceInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Latest callback without making `load` (and the auto-load) depend on its identity.
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onFailedRef.current = onFailed;
  });

  const deviceId = device.id;
  useEffect(() => {
    setInfo(null);
    setError(null);
  }, [deviceId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setInfo(await getDeviceInfo(deviceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      onFailedRef.current();
    } finally {
      setLoading(false);
    }
  }, [deviceId]);

  // The server authenticates with the stored admin password, so every device loads on open. Devices without a stored
  // password never get here: the tab asks for the admin password first.
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="sh:flex sh:flex-col sh:gap-4">
      {error && (
        <StatusAlert status="danger" title={t('info.loadError')}>
          {error}
        </StatusAlert>
      )}
      {loading && !info ? (
        <div className="sh:flex sh:flex-col sh:gap-4" aria-hidden="true">
          <Skeleton className="sh:h-32 sh:w-full sh:rounded-xl" />
          <Skeleton className="sh:h-32 sh:w-full sh:rounded-xl" />
          <Skeleton className="sh:h-32 sh:w-full sh:rounded-xl" />
        </div>
      ) : info ? (
        <DeviceInfoCards info={info} />
      ) : null}
      <div className="sh:flex sh:w-full sh:items-center sh:justify-between sh:gap-3">
        <span className="sh:text-xs sh:text-default-500">
          {info ? t('info.updated', { time: formatDateTime(info.fetchedAt) }) : ''}
        </span>
        <Button variant="secondary" onPress={() => void load()} isPending={loading} data-cy="shelly-info-refresh">
          <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('common.refresh')}
        </Button>
      </div>
    </div>
  );
}
