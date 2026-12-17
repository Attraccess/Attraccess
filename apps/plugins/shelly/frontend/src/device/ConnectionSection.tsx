// Settings section "Connection": where the plugin reaches the device, how it is protected and the last probe.
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { needsAdminPassword, reprobeDevice, type ShellyDevice } from '../api';
import { AuthChip } from '../devices/AuthChip';
import { useAddressLabel } from '../devices/useAddressLabel';
import { useShellyTranslations } from '../i18n';
import { WithShellyDevice } from './WithShellyDevice';

function ConnectionDetails({ device, reload }: { device: ShellyDevice; reload: () => Promise<void> }) {
  const { t } = useShellyTranslations();
  const addressLabel = useAddressLabel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation =
    device.generation === null
      ? t('devices.unknown')
      : t(device.generation === 1 ? 'devices.generation' : 'devices.generationPlus', { generation: device.generation });

  const reprobe = async () => {
    setBusy(true);
    setError(null);
    try {
      await reprobeDevice(device.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sh:flex sh:flex-col sh:gap-4">
      <dl className="sh:grid sh:grid-cols-[auto_1fr] sh:items-center sh:gap-x-4 sh:gap-y-2 sh:text-sm">
        <dt className="sh:text-muted">{t('devices.address')}</dt>
        <dd>{addressLabel(device)}</dd>
        <dt className="sh:text-muted">{t('devices.model')}</dt>
        <dd>
          {device.model ?? '—'} · {generation}
        </dd>
        <dt className="sh:text-muted">{t('devices.auth')}</dt>
        <dd>
          <AuthChip device={device} />
        </dd>
      </dl>
      {device.lastProbeError && (
        <StatusAlert status="warning" data-cy="shelly-probe-error">
          {t('devices.probeError', { message: device.lastProbeError })}
        </StatusAlert>
      )}
      {error && <StatusAlert status="danger">{error}</StatusAlert>}
      {!needsAdminPassword(device) && (
        <div className="sh:flex sh:justify-end">
          <Button variant="secondary" isPending={busy} onPress={() => void reprobe()} data-cy="shelly-device-reprobe">
            <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('devices.reprobe')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ConnectionSection({ deviceId }: { deviceId: string }) {
  return (
    <WithShellyDevice deviceId={deviceId}>
      {(device, reload) => <ConnectionDetails device={device} reload={reload} />}
    </WithShellyDevice>
  );
}
