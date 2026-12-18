import { Button, useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { PauseIcon, PlayIcon, RotateCwIcon } from 'lucide-react';
import { useLiveSamples } from '../samples/LiveSamplesContext';
import type { ServerSamples } from '../samples/serverSamples';
import { useSamplesSelector } from '../samples/useSamplesSelector';
import { useFormTranslations } from '../useFormTranslations';

const topicCount = ({ topics }: ServerSamples) => topics.size;

/** Whether the form hears the messages of a server, which its fields suggest from, with a way to stop it. */
export function ListeningLine({ serverId }: Readonly<{ serverId: number }>) {
  const { t } = useFormTranslations();
  const formatNumber = useNumberFormatter();
  const live = useLiveSamples();
  const count = useSamplesSelector(serverId, topicCount, 'topics');
  const { data: servers = [] } = useMqttServersGetAll();
  const status = live?.statusOf(serverId) ?? 'off';
  if (!live || status === 'off') return null;

  const server = servers.find(({ id }) => id === serverId)?.name ?? t('connections.titleMqtt');
  const seen =
    count === 0 ? t('samples.noMessages') : t('samples.topicsSeen', { count, formattedCount: formatNumber(count) });
  // One button for every state, so that it keeps the focus when trying again works.
  const button = (
    {
      listening: {
        icon: PauseIcon,
        label: 'samples.pause',
        name: 'samples.pauseOn',
        act: () => live.setPaused(serverId, true),
      },
      paused: {
        icon: PlayIcon,
        label: 'samples.resume',
        name: 'samples.resumeOn',
        act: () => live.setPaused(serverId, false),
      },
      unavailable: {
        icon: RotateCwIcon,
        label: 'samples.retry',
        name: 'samples.retryOn',
        act: () => live.retry(serverId),
      },
    } as const
  )[status];
  const Icon = button.icon;

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-cy="device-listening">
      <p>
        {status === 'listening' && t('samples.listening', { server, seen })}
        {status === 'paused' && t('samples.paused', { server, seen })}
        {/* Always there, so that a failure is announced; the count changes several times a second and is not. */}
        <span role="status">{status === 'unavailable' && t('samples.unavailable')}</span>
      </p>
      <Button
        size="sm"
        variant="ghost"
        onPress={button.act}
        aria-label={t(button.name, { server })}
        data-cy={status === 'unavailable' ? 'device-listening-retry' : 'device-listening-toggle'}
      >
        <Icon className="size-4" />
        {t(button.label)}
      </Button>
    </div>
  );
}
