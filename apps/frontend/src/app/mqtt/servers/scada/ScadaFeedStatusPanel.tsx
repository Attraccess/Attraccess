import { Card, Chip } from '@heroui/react';
import { Button, DateTimeDisplay, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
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
  const { success, error: showError, licenseRefusal } = useToastMessage();
  const path = { serverId: mqttServerId };
  const { data: status, isError, refetch } = useScadaFeedStatus({ path }, undefined, { refetchInterval: REFRESH_MS });
  const rebirth = useScadaFeedRebirth(undefined, {
    onSuccess: () => success({ title: t('status.rebirthRequested') }),
    onError: (err: Error) => {
      if (licenseRefusal(err)) return;
      showError({ title: t('status.rebirthFailed'), description: getApiErrorMessage(err) });
    },
  });

  if (isError) {
    return (
      <div className="flex flex-col gap-2">
        <StatusAlert status="danger" data-cy="scada-feed-status-load-error">
          {t('status.loadFailed')}
        </StatusAlert>
        <div>
          <Button variant="secondary" onPress={() => void refetch()} data-cy="scada-feed-status-retry">
            {t('retry')}
          </Button>
        </div>
      </div>
    );
  }
  if (!status) return null;

  const disabled = status.state === ScadaFeedState.DISABLED;
  const connected = status.state === ScadaFeedState.CONNECTED;
  // The error is free text: on a narrow screen it takes the whole width, below its label.
  const rows: [label: string, value: React.ReactNode, wide?: boolean][] = [
    [t('status.bdSeq'), status.bdSeq ?? '-'],
    [t('status.lastBirth'), status.lastBirthAt ? <DateTimeDisplay date={status.lastBirthAt} /> : t('status.never')],
    [t('status.devices'), status.publishedDevices],
    [t('status.messages'), status.messagesSent],
  ];
  if (status.lastError) rows.push([t('status.lastError'), status.lastError, true]);

  return (
    <Card variant="secondary" data-cy="scada-feed-status">
      <Card.Header className="flex flex-row items-center justify-between gap-3">
        <Card.Title>{t('status.title')}</Card.Title>
        <Chip color={STATE_COLORS[status.state]} size="sm" data-cy="scada-feed-status-state">
          {t(`status.state.${status.state}`)}
        </Chip>
      </Card.Header>
      <Card.Content>
        {disabled ? (
          <p className="text-sm text-muted" data-cy="scada-feed-status-disabled">
            {t('status.disabledHint')}
          </p>
        ) : (
          // Long labels wrap at 60 %: at their full width they would squeeze the values to a few characters.
          <dl className="grid grid-cols-[fit-content(60%)_1fr] gap-x-4 gap-y-1 text-sm">
            {rows.map(([label, value, wide]) => (
              <div key={label} className="contents">
                <dt className={wide ? 'text-muted max-sm:col-span-2' : 'text-muted'}>{label}</dt>
                <dd className={wide ? 'wrap-anywhere max-sm:col-span-2' : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card.Content>
      {!disabled && (
        <Card.Footer className="flex flex-col items-start gap-1">
          <Button
            variant="secondary"
            isDisabled={!connected}
            isPending={rebirth.isPending}
            onPress={() => rebirth.mutate({ path })}
            data-cy="scada-feed-rebirth"
          >
            {t('status.rebirth')}
          </Button>
          {!connected && (
            <p className="text-sm text-muted" data-cy="scada-feed-rebirth-hint">
              {t('status.rebirthHint')}
            </p>
          )}
        </Card.Footer>
      )}
    </Card>
  );
}
