// Auto-discovery (ATT-497): runs mDNS + a subnet scan on the server and
// reports what landed in the registry.
//
// The subnet field is optional but, in practice, required for the common
// deployment: inside Docker the API cannot see LAN multicast and its own network
// is the container bridge, so the operator names their LAN CIDR here.
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Chip, Form, Spinner } from '@heroui/react';
import { SearchIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { discoverDevices, listDevices, type DiscoveryResult } from '../api';
import { TextFieldRow } from '../shared/TextFieldRow';
import { useShellyTranslations } from '../i18n';

function ResultSummary({
  result,
  hardwareIds,
  onOpen,
}: {
  result: DiscoveryResult;
  /** The host's name of each found device (its hardware ID), by the plugin's record ID; known once it answered. */
  hardwareIds: Record<number, string>;
  onOpen: (deviceId: string) => void;
}) {
  const { t } = useShellyTranslations();
  const added = result.devices.filter((device) => device.isNew).length;
  const scanned = result.subnets.length > 0 ? result.subnets.join(', ') : t('discovery.mdnsOnly');

  return (
    <div className="sh:flex sh:flex-col sh:gap-3" data-cy="shelly-discover-result">
      <StatusAlert
        status={result.devices.length > 0 ? 'success' : 'warning'}
        title={
          result.devices.length > 0
            ? t('discovery.found', { count: result.devices.length, added })
            : t('discovery.empty')
        }
      >
        {t('discovery.probed', { count: result.probed, subnets: scanned })}
      </StatusAlert>

      {result.devices.length === 0 && <p className="sh:text-sm sh:text-muted">{t('discovery.hint')}</p>}

      <ul className="sh:flex sh:flex-col sh:gap-2">
        {result.devices.map((device) => (
          <li
            key={device.deviceId}
            className="sh:flex sh:flex-wrap sh:items-center sh:justify-between sh:gap-2 sh:rounded-lg sh:bg-surface sh:px-3 sh:py-2"
            data-cy={`shelly-discovered-${device.deviceId}`}
          >
            <div className="sh:min-w-0">
              <div className="sh:truncate sh:font-medium sh:text-foreground">{device.name}</div>
              <div className="sh:text-xs sh:text-muted">
                {device.ipAddress} · {t('devices.generation', { generation: device.generation })} ·{' '}
                {t('discovery.via', { source: device.source === 'mdns' ? 'mDNS' : t('discovery.scan') })}
              </div>
            </div>
            <div className="sh:flex sh:items-center sh:gap-2">
              <Chip variant="soft" color={device.isNew ? 'success' : 'default'}>
                {t(device.isNew ? 'discovery.added' : 'discovery.known')}
              </Chip>
              {hardwareIds[device.deviceId] && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => onOpen(hardwareIds[device.deviceId])}
                  data-cy={`shelly-discovered-open-${device.deviceId}`}
                >
                  {t('discovery.open')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DiscoverPanel({
  onOpen,
  onCancel,
  onDone,
  autoStart = false,
}: {
  /** Opens the page of a found device. */
  onOpen: (deviceId: string) => void;
  onCancel: () => void;
  /** Leaves after a search, which may have added devices. */
  onDone: () => void;
  /** Search once when the panel opens, so the found devices are the first thing the user sees. */
  autoStart?: boolean;
}) {
  const { t } = useShellyTranslations();
  const [cidr, setCidr] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [hardwareIds, setHardwareIds] = useState<Record<number, string>>({});

  // The button is both type="submit" and onPress={submit}, so one click can call
  // this twice; a ref (not the state) because both calls land in the same tick.
  const inFlight = useRef(false);

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const discovered = await discoverDevices({ cidr: cidr.trim() || undefined });
      setResult(discovered);
      // The host names a device by its hardware ID, which the plugin's record carries once the device answered.
      const known = await listDevices().catch(() => []);
      setHardwareIds(
        Object.fromEntries(
          known.flatMap((device) => (device.hardwareId ? [[device.id, device.hardwareId] as const] : [])),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }, [cidr]);

  useEffect(() => {
    if (autoStart) void submit();
    // Once, when the panel opens; later searches are the user's.
  }, []);

  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="sh:flex sh:flex-col sh:gap-4"
    >
      <p className="sh:text-sm sh:text-muted">{t('discovery.description')}</p>
      <TextFieldRow
        label={t('discovery.subnet')}
        value={cidr}
        onChange={setCidr}
        placeholder="192.168.1.0/24"
        description={t('discovery.subnetDescription')}
        dataCy="shelly-discover-cidr"
      />

      {error && (
        <StatusAlert status="danger" title={t('discovery.error')} data-cy="shelly-discover-error">
          {error}
        </StatusAlert>
      )}

      {running && (
        <div className="sh:flex sh:items-center sh:gap-3 sh:text-sm sh:text-muted">
          <Spinner color="accent" size="sm" />
          {t('discovery.running')}
        </div>
      )}

      {result && !running && <ResultSummary result={result} hardwareIds={hardwareIds} onOpen={onOpen} />}

      <div className="sh:flex sh:justify-end sh:gap-2 sh:pt-2">
        <Button variant="secondary" onPress={result ? onDone : onCancel} data-cy="shelly-discover-close">
          {t(result ? 'common.done' : 'common.cancel')}
        </Button>
        <Button variant="primary" type="submit" isPending={running} onPress={submit} data-cy="shelly-discover-submit">
          <SearchIcon className="sh:h-4 sh:w-4" /> {t('discovery.start')}
        </Button>
      </div>
      <input type="submit" hidden />
    </Form>
  );
}
