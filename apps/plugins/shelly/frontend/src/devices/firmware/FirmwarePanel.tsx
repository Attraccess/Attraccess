import {
  Button,
  StatusAlert,
  TableDataLoadingIndicator,
  type TranslationMessage,
} from '@attraccess/plugins-frontend-ui';
import { usePluginLiveUpdates } from '@attraccess/plugins-frontend-sdk';
import { Spinner } from '@heroui/react';
import { DownloadIcon, RefreshCwIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getFirmware,
  startFirmwareUpdate,
  type FirmwareStage,
  type FirmwareStatus,
  type ShellyDevice,
} from '../../api';
import { useShellyTranslations } from '../../i18n';
import { FirmwareDetails } from './FirmwareDetails';
import { shortVersion } from './shortVersion';

// A Shelly OTA takes ~30-90s including the reboot; past this we stop claiming
// progress and let the operator re-check manually.
const UPDATE_TIMEOUT_MS = 5 * 60 * 1000;
const STAGES: FirmwareStage[] = ['stable', 'beta'];

export function FirmwarePanel({
  device,
  onUpdated,
  onFailed,
}: {
  device: ShellyDevice;
  onUpdated: () => void;
  /** A failed call may have changed the device (e.g. its stored password was rejected): reload the list. */
  onFailed: () => void;
}) {
  const { t, tMessage } = useShellyTranslations();
  const [status, setStatus] = useState<FirmwareStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | TranslationMessage | null>(null);
  const [installing, setInstalling] = useState<FirmwareStage | null>(null);
  const [installedVersion, setInstalledVersion] = useState<string | null>(null);
  const targetVersion = useRef<string | null>(null);
  const deadline = useRef(0);
  // Latest callback without making `load` (and the load on open) depend on its identity.
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onFailedRef.current = onFailed;
  });

  // The server authenticates with the stored admin password.
  const deviceId = device.id;
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await getFirmware(deviceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      onFailedRef.current();
    } finally {
      setLoading(false);
    }
  }, [deviceId]);

  useEffect(() => {
    setStatus(null);
    setInstalling(null);
    setInstalledVersion(null);
    setError(null);
    void load();
  }, [deviceId, load]);

  const install = useCallback(
    async (stage: FirmwareStage) => {
      setError(null);
      setInstalling(stage);
      targetVersion.current = status?.available[stage] ?? null;
      deadline.current = Date.now() + UPDATE_TIMEOUT_MS;
      try {
        await startFirmwareUpdate(deviceId, { stage });
      } catch (err) {
        setInstalling(null);
        setError(err instanceof Error ? err.message : String(err));
        onFailedRef.current();
      }
    },
    [deviceId, status],
  );

  usePluginLiveUpdates<{ eventType: 'snapshot'; value: FirmwareStatus } | { eventType: 'unavailable' }>({
    plugin: 'shelly',
    topic: 'firmware',
    identifier: String(deviceId),
    enabled: !!installing,
    onUpdate: (event) => {
      if (event.eventType !== 'snapshot') return;
      const next = event.value;
      setStatus(next);
      const done = targetVersion.current ? next.currentVersion === targetVersion.current : !next.hasUpdate;
      if (done && next.state !== 'updating' && next.state !== 'pending') {
        setInstalling(null);
        setInstalledVersion(next.currentVersion);
        onUpdated();
      }
    },
  });

  // The deadline must still fire if the stream/device is offline or silently rolls back.
  useEffect(() => {
    if (!installing) return;
    const timeout = setTimeout(
      () => {
        setInstalling(null);
        setError({ key: 'firmware.timeout' });
      },
      Math.max(0, deadline.current - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [installing]);

  return (
    <div className="sh:flex sh:flex-col sh:gap-4">
      {error && (
        <StatusAlert status="danger" title={t('firmware.error')} data-cy="shelly-firmware-error">
          {tMessage(error)}
        </StatusAlert>
      )}

      {installing && (
        <StatusAlert status="accent" title={t('firmware.running')} data-cy="shelly-firmware-progress">
          <span className="sh:flex sh:items-center sh:gap-2">
            <Spinner size="sm" color="accent" />
            {t('firmware.installing', {
              stage: t(`firmware.${installing}Stage`),
              version: targetVersion.current ? ` (${targetVersion.current})` : '',
            })}
          </span>
        </StatusAlert>
      )}

      {installedVersion && !installing && (
        <StatusAlert status="success" title={t('firmware.finished')} data-cy="shelly-firmware-success">
          {t('firmware.success', { version: installedVersion })}
        </StatusAlert>
      )}

      {loading && !status ? <TableDataLoadingIndicator /> : <FirmwareDetails status={status} />}

      {/* Wraps because the install labels carry a version string. */}
      <div className="sh:flex sh:flex-wrap sh:gap-2">
        <Button
          variant="secondary"
          onPress={load}
          isPending={loading}
          isDisabled={!!installing}
          data-cy="shelly-firmware-refresh"
        >
          <RefreshCwIcon className="sh:h-4 sh:w-4" /> {t('firmware.recheck')}
        </Button>
        {STAGES.map((stage) => {
          const version = status?.available[stage];
          if (!version) return null;
          return (
            <Button
              key={stage}
              variant={stage === 'stable' ? 'primary' : 'secondary'}
              onPress={() => install(stage)}
              isPending={installing === stage}
              isDisabled={!!installing}
              data-cy={`shelly-firmware-install-${stage}`}
              aria-label={t('firmware.installLabel', { stage: t(`firmware.${stage}Stage`), version })}
            >
              <DownloadIcon className="sh:h-4 sh:w-4" />{' '}
              {t('firmware.install', { stage: t(`firmware.${stage}Stage`), version: shortVersion(version) })}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
