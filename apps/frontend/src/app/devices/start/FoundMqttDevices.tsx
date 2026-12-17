import { useMqttDevicesDiscover, type ApiError, type DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { RefreshCwIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../../../utils/apiError';
import { deviceReasonText } from '../shared/deviceReasonText';
import { AddFoundDeviceDialog } from './AddFoundDeviceDialog';
import { FoundDeviceCard } from './FoundDeviceCard';
import { SearchSettings } from './SearchSettings';
import { useAddFoundDevices } from './useAddFoundDevices';
import { useStartTranslations } from './useStartTranslations';

const USUAL_PREFIX = 'homeassistant';
/** The rule of the API. */
const PREFIX = /^[^+#/]+(\/[^+#/]+)*$/;

interface FoundMqttDevicesProps {
  /** One device was added; its ID. */
  onAdded: (deviceId: string) => void;
}

/** Devices that announce themselves on any of the MQTT servers, searched for as soon as it opens. */
export function FoundMqttDevices({ onAdded }: Readonly<FoundMqttDevicesProps>) {
  const { t, language } = useStartTranslations();
  const [prefix, setPrefix] = useState(USUAL_PREFIX);
  const [chosen, setChosen] = useState<DiscoveredDeviceDto | null>(null);
  const { mutate, data, error, isPending } = useMqttDevicesDiscover();
  const { add, isAdding, failed } = useAddFoundDevices();
  const searched = prefix.trim() || USUAL_PREFIX;
  const isPrefixValid = PREFIX.test(searched);
  const search = () => mutate({ body: { prefix: searched, language } });

  const isStarted = useRef(false);
  useEffect(() => {
    if (isStarted.current) return;
    isStarted.current = true;
    mutate({ body: { prefix: USUAL_PREFIX, language } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Once, when the page opens.
  }, []);

  const addChosen = async (name: string) => {
    if (!chosen) return;
    const [done] = await add([{ ...chosen, name }]);
    if (done) onAdded(done.id);
    else setChosen(null);
  };

  const problems = (data?.servers ?? []).filter(({ problem }) => problem !== null);
  return (
    <section className="flex flex-col gap-4" data-cy="device-find">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">{t('find.title')}</h2>
          <Chip size="sm" color="success" variant="soft" data-cy="device-find-live">
            {t('find.live')}
          </Chip>
        </div>
        <Button
          size="sm"
          variant="secondary"
          isPending={isPending}
          isDisabled={!isPrefixValid}
          onPress={search}
          data-cy="device-find-search"
        >
          <RefreshCwIcon className="size-4" />
          {t('find.search')}
        </Button>
      </div>
      <SearchSettings prefix={prefix} onChange={setPrefix} isValid={isPrefixValid} />
      {isPending && (
        <p className="text-sm" aria-live="polite">
          {t('find.searching')}
        </p>
      )}
      {error && (
        <StatusAlert status="danger" title={t('find.failed')}>
          {getApiErrorMessage(error as ApiError | Error)}
        </StatusAlert>
      )}
      {data?.reason && (
        <StatusAlert
          status="warning"
          title={t('find.impossible', { reason: deviceReasonText(data.reason, language) })}
        />
      )}
      {problems.length > 0 && (
        <ul className="text-sm text-muted" data-cy="device-find-problems">
          {problems.map(({ id, name, problem }) => (
            <li key={id}>
              {problem === 'broker_disconnected' || problem === 'search_failed'
                ? t(`find.problems.${problem}`, { name })
                : t('find.problems.other', { name, reason: deviceReasonText(problem ?? '', language) })}
            </li>
          ))}
        </ul>
      )}
      {data && !data.reason && !isPending && (
        <>
          {data.devices.length === 0 ? (
            <StatusAlert status="default" title={t('find.nothing')}>
              {t('find.nothingText')}
            </StatusAlert>
          ) : (
            <p className="font-medium" aria-live="polite">
              {t('find.found', { count: data.devices.length })}
            </p>
          )}
          {data.devices.map((device) => (
            <FoundDeviceCard key={device.discoveryId} device={device} onAdd={() => setChosen(device)} />
          ))}
        </>
      )}
      {failed.length > 0 && (
        <StatusAlert status="danger" title={t('find.addFailed')} data-cy="device-find-failed">
          <ul className="list-disc pl-5 wrap-anywhere">
            {failed.map(({ name, reason }) => (
              <li key={name}>{t('find.addFailedItem', { name, reason })}</li>
            ))}
          </ul>
        </StatusAlert>
      )}
      {chosen && (
        <AddFoundDeviceDialog
          deviceName={chosen.name}
          isPending={isAdding}
          onSubmit={(name) => void addChosen(name)}
          onClose={() => setChosen(null)}
        />
      )}
    </section>
  );
}
