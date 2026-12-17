import { Button, useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { PauseIcon, PlayIcon, RotateCwIcon } from 'lucide-react';
import { useLiveSamples } from '../samples/LiveSamplesContext';
import { useServerSamples } from '../samples/useServerSamples';
import { useFormTranslations } from '../useFormTranslations';

/** Whether the form hears the messages of a server, which its fields suggest from, with a way to stop it. */
export function ListeningLine({ serverId }: Readonly<{ serverId: number }>) {
  const { t } = useFormTranslations();
  const formatNumber = useNumberFormatter();
  const live = useLiveSamples();
  const { topics } = useServerSamples({ serverId });
  const { data: servers = [] } = useMqttServersGetAll();
  const status = live?.statusOf(serverId) ?? 'off';
  if (!live || status === 'off') return null;

  const server = servers.find(({ id }) => id === serverId)?.name ?? t('connections.mqtt');
  const count = topics.size;
  const seen =
    count === 0 ? t('samples.noMessages') : t('samples.topicsSeen', { count, formattedCount: formatNumber(count) });
  const text = {
    listening: t('samples.listening', { server, seen }),
    paused: t('samples.paused', { server, seen }),
    unavailable: t('samples.unavailable'),
  }[status];

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-cy="device-listening">
      {/* The count changes several times a second: only a failure is announced. */}
      <p role={status === 'unavailable' ? 'status' : undefined}>{text}</p>
      {status === 'unavailable' ? (
        <Button
          size="sm"
          variant="ghost"
          onPress={() => live.retry(serverId)}
          aria-label={t('samples.retryOn', { server })}
          data-cy="device-listening-retry"
        >
          <RotateCwIcon className="size-4" />
          {t('samples.retry')}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          onPress={() => live.setPaused(serverId, status === 'listening')}
          aria-label={t(status === 'listening' ? 'samples.pauseOn' : 'samples.resumeOn', { server })}
          data-cy="device-listening-toggle"
        >
          {status === 'listening' ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
          {t(status === 'listening' ? 'samples.pause' : 'samples.resume')}
        </Button>
      )}
    </div>
  );
}
