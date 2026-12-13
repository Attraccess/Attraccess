import { Button, StandardDrawer, StatusAlert, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Skeleton } from '@heroui/react';
import { InfoIcon, RefreshCwIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDeviceInfo, type ShellyDevice, type ShellyDeviceInfo } from '../../api';
import { useShellyTranslations } from '../../i18n';
import { useAddressLabel } from '../useAddressLabel';
import { DeviceInfoCards } from './DeviceInfoCards';

export function DeviceInfoDrawer({
  device,
  onOpenChange,
  onFailed,
}: {
  device: ShellyDevice | null;
  onOpenChange: (open: boolean) => void;
  /** A failed load may have changed the device (e.g. its stored password was rejected): reload the list. */
  onFailed: () => void;
}) {
  const { t } = useShellyTranslations();
  const addressLabel = useAddressLabel();
  const formatDateTime = useDateTimeFormatter({ showDate: false, showSeconds: true });
  const [info, setInfo] = useState<ShellyDeviceInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Latest callback without making `load` (and the auto-load) depend on its identity.
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onFailedRef.current = onFailed;
  });

  useEffect(() => {
    if (device) {
      setInfo(null);
      setError(null);
    }
  }, [device]);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const load = useCallback(async () => {
    if (!device) return;
    setLoading(true);
    setError(null);
    try {
      setInfo(await getDeviceInfo(device.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      onFailedRef.current();
    } finally {
      setLoading(false);
    }
  }, [device]);

  // The server authenticates with the stored admin password, so every device loads on open. Devices without a stored
  // password never get here: their row offers only "Store admin password".
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <StandardDrawer isOpen={!!device} onOpenChange={onOpenChange}>
      <DrawerHeader>
        <div className="sh:flex sh:w-full sh:items-start sh:justify-between sh:gap-3">
          <div className="sh:flex sh:min-w-0 sh:flex-col sh:gap-1">
            <div className="sh:flex sh:items-center sh:gap-2">
              <InfoIcon className="sh:h-5 sh:w-5 sh:shrink-0 sh:text-accent-soft-foreground" />
              <DrawerHeading className="sh:text-lg sh:font-semibold">{device?.name ?? t('info.title')}</DrawerHeading>
            </div>
            {device && <p className="sh:text-sm sh:text-muted">{addressLabel(device)}</p>}
          </div>
          <Button isIconOnly variant="ghost" aria-label={t('common.close')} onPress={close}>
            <XIcon size={16} />
          </Button>
        </div>
      </DrawerHeader>
      <DrawerBody>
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
        </div>
      </DrawerBody>
      <DrawerFooter>
        <div className="sh:flex sh:w-full sh:items-center sh:justify-between sh:gap-3">
          <span className="sh:text-xs sh:text-default-500">
            {info ? t('info.updated', { time: formatDateTime(info.fetchedAt) }) : ''}
          </span>
          <Button variant="secondary" onPress={() => void load()} isPending={loading} data-cy="shelly-info-refresh">
            <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('common.refresh')}
          </Button>
        </div>
      </DrawerFooter>
    </StandardDrawer>
  );
}
