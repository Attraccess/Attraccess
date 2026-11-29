import { Card, Chip } from '@heroui/react';
import { Button, DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ScadaFeedState, useScadaFeedRebirth, useScadaFeedStatus } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import en from './en.json';
import de from './de.json';

const REFRESH_MS = 5_000;

const STATE_COLORS = {
  [ScadaFeedState.CONNECTED]: 'success',
  [ScadaFeedState.WAITING_FOR_HOST]: 'warning',
  [ScadaFeedState.DISCONNECTED]: 'danger',
  [ScadaFeedState.DISABLED]: 'default',
} as const;

export function ScadaFeedStatusPanel({ mqttServerId }: Readonly<{ mqttServerId: number }>) {
  const { t } = useTranslations({ en, de });
  const { success, error: showError } = useToastMessage();
  const path = { serverId: mqttServerId };
  const { data: status, isError } = useScadaFeedStatus({ path }, undefined, { refetchInterval: REFRESH_MS });
  const rebirth = useScadaFeedRebirth(undefined, {
    onSuccess: () => success({ title: t('status.rebirthRequested') }),
    onError: (err: Error) => showError({ title: t('status.rebirthFailed'), description: getApiErrorMessage(err) }),
  });

  if (isError) return <p className="text-sm text-danger">{t('status.loadFailed')}</p>;
  if (!status) return null;

  const rows: [string, React.ReactNode][] = [
    [t('status.bdSeq'), status.bdSeq ?? '-'],
    [t('status.lastBirth'), status.lastBirthAt ? <DateTimeDisplay date={status.lastBirthAt} /> : t('status.never')],
    [t('status.devices'), status.publishedDevices],
    [t('status.messages'), status.messagesSent],
    ...(status.lastError ? [[t('status.lastError'), status.lastError] as [string, React.ReactNode]] : []),
  ];

  return (
    <Card data-cy="scada-feed-status">
      <Card.Header className="flex flex-row items-center justify-between gap-3">
        <Card.Title>{t('status.title')}</Card.Title>
        <Chip color={STATE_COLORS[status.state]} size="sm" data-cy="scada-feed-status-state">
          {t(`status.state.${status.state}`)}
        </Chip>
      </Card.Header>
      <Card.Content>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </Card.Content>
      <Card.Footer>
        <Button
          variant="secondary"
          isDisabled={status.state !== ScadaFeedState.CONNECTED}
          isPending={rebirth.isPending}
          onPress={() => rebirth.mutate({ path })}
          data-cy="scada-feed-rebirth"
        >
          {t('status.rebirth')}
        </Button>
      </Card.Footer>
    </Card>
  );
}
