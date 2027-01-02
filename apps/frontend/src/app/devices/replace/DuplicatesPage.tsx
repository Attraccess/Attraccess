import { useDevicesKeepBothDevices } from '@attraccess/react-query-client';
import { Button, TableDataLoadingIndicator, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Card, Chip } from '@heroui/react';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { deviceErrorText } from '../shared/deviceErrorText';
import { DEVICES_PATH } from '../shared/devicePaths';
import { useRefreshDevices } from '../shared/useRefreshDevices';
import { replaceMqttDevicePath } from './replacePaths';
import { useMqttDuplicates } from './useMqttDuplicates';
import { useReplaceTranslations } from './useReplaceTranslations';

/** The MQTT devices that are probably Zigbee devices, to replace them or to keep both. */
export function DuplicatesPage() {
  const { t, language } = useReplaceTranslations();
  const navigate = useNavigate();
  const refresh = useRefreshDevices();
  const { entries: found, undecided: entries = [], isLoading, refetch } = useMqttDuplicates();
  const page = useRef<HTMLDivElement>(null);
  const keep = useDevicesKeepBothDevices(undefined, {
    onSuccess: () => {
      void refresh();
      // The row goes, and the pressed button with it.
      page.current?.focus();
    },
  });

  const body = () => {
    if (isLoading) return <TableDataLoadingIndicator />;
    if (!found)
      return (
        <StatusAlert status="danger" role="alert" title={t('duplicates.loadError')}>
          <Button size="sm" variant="secondary" onPress={() => void refetch()}>
            {t('page.retry')}
          </Button>
        </StatusAlert>
      );
    if (entries.length === 0) return <p>{t(found.length > 0 ? 'duplicates.decided' : 'duplicates.empty')}</p>;
    return (
      <>
        <Card>
          <ul className="divide-y divide-separator">
            {entries.map(({ id, name, target, topic, flows }) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 wrap-anywhere">
                  <p className="flex items-center gap-2 font-medium">
                    {name} <Chip size="sm">MQTT</Chip>
                  </p>
                  <p className="text-sm text-muted">
                    {t('duplicates.probably', { name: target.name, provider: target.providerName, topic })}
                    {' · '}
                    {flows > 0 ? t('duplicates.flows', { count: flows }) : t('duplicates.unused')}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    aria-label={t('duplicates.replaceDevice', { name })}
                    onPress={() => navigate(replaceMqttDevicePath(id))}
                  >
                    {t('duplicates.replace')}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={t('duplicates.keepBothOf', { name })}
                    isPending={keep.isPending && keep.variables?.path.id === id}
                    onPress={() =>
                      keep.mutate({ path: { id }, body: { provider: target.provider, deviceId: target.deviceId } })
                    }
                  >
                    {t('duplicates.keepBoth')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <p className="text-sm text-muted">{t('duplicates.hint')}</p>
      </>
    );
  };

  return (
    <div>
      <PageHeader title={t('duplicates.title')} subtitle={t('duplicates.subtitle')} backTo={DEVICES_PATH} />
      <div
        className="flex flex-col gap-3 outline-none"
        ref={page}
        tabIndex={-1}
        aria-label={t('duplicates.title')}
        role="region"
      >
        {keep.error ? (
          <StatusAlert status="danger" role="alert">
            {deviceErrorText(keep.error, t('duplicates.keepError'), language)}
          </StatusAlert>
        ) : null}
        {body()}
      </div>
    </div>
  );
}
