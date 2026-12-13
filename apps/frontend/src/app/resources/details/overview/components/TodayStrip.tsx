import { CSSProperties, useMemo } from 'react';
import { Surface, cn } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  UseResourceUsageGetHistoryKeyFn,
  useResourceUsageGetActiveSession,
  useResourceUsageGetHistory,
} from '@attraccess/react-query-client';
import { useDateTimeFormatter, useMotionLevel, useNow, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../../../hooks/useAuth';
import { useLiveUpdates } from '../../../../../utils/live-updates';
import { SESSION_EVENTS } from '../../../usage/sessionEvents';
import { buildTodayBlocks, dayBounds } from '../model/todayBlocks';
import de from '../todayStrip.de.json';
import en from '../todayStrip.en.json';

const HOUR_MARKS = [0, 6, 12, 18] as const;
const DAY_MS = 24 * 3600_000;

/**
 * Today's sessions of this resource as blocks on a 24 hour track, with a "now" line. Finished sessions are fetched once
 * (and again when a session starts, ends or is taken over, and at midnight); the running ones grow live. It carries no
 * names: the history endpoint already redacts by access, and the strip shows what it gets.
 */
export function TodayStrip({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const { level } = useMotionLevel();
  const queryClient = useQueryClient();
  // Continuous at Full (1 s, eased linearly); a step every minute otherwise.
  const now = useNow(level === 'full' ? 1000 : 60_000);
  const formatTime = useDateTimeFormatter({ showDate: false });

  const day = dayBounds(now);
  const dayKey = day.start.getTime();
  // A session that ended today can have started yesterday, so the query reaches back a day before midnight.
  const startedAfter = useMemo(() => new Date(dayKey - DAY_MS).toISOString(), [dayKey]);

  const { data: history } = useResourceUsageGetHistory({
    path: { resourceId },
    query: { startedAfter, limit: 100, page: 1 },
  });
  const { data: active } = useResourceUsageGetActiveSession({ path: { resourceId } });

  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (event: { eventType?: string }) => {
      if (!SESSION_EVENTS.has(event.eventType ?? '')) return;
      void queryClient.invalidateQueries({ queryKey: UseResourceUsageGetHistoryKeyFn({ path: { resourceId } }) });
    },
  });

  const activeSessions = active?.usages ?? (active?.usage ? [active.usage] : []);
  const blocks = buildTodayBlocks(history?.data ?? [], activeSessions, now, user?.id);
  const nowPct = ((now.getTime() - day.start.getTime()) / (day.end.getTime() - day.start.getTime())) * 100;

  const range = (from: Date, to: Date) => `${formatTime(from)}–${formatTime(to)}`;
  const hourLabel = (hour: number) =>
    formatTime(new Date(day.start.getFullYear(), day.start.getMonth(), day.start.getDate(), hour));
  const midnight = hourLabel(0);
  const endLabel = /^0?0[:.]00/.test(String(midnight)) ? '24:00' : formatTime(day.end);

  return (
    <Surface variant="transparent" className="rounded-xl border border-separator p-3" data-cy="today-strip">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-medium">{t('title')}</span>
        <span className="text-muted" data-cy="today-strip-count">
          {t('sessions', { count: blocks.length })}
        </span>
      </div>
      <div className="relative h-7 rounded-md bg-surface-secondary" aria-hidden="true">
        {blocks.map((block) => (
          <span
            key={block.key}
            title={range(block.from, block.to)}
            className={cn(
              'absolute inset-y-1 rounded-sm',
              block.running ? (block.mine ? 'motion-creep bg-accent' : 'motion-creep bg-warning') : 'bg-accent/35',
            )}
            style={
              {
                left: `${block.startPct}%`,
                width: `${Math.max(block.endPct - block.startPct, 0.4)}%`,
              } as CSSProperties
            }
          />
        ))}
        <span className="motion-creep absolute -inset-y-0.5 w-px bg-foreground" style={{ left: `${nowPct}%` }}>
          <span className="absolute -left-[3px] -top-[3px] size-[7px] rounded-full bg-foreground" />
        </span>
      </div>
      {/* Each label sits at its own hour (25 % steps), not spread by its width. */}
      <div className="relative mt-1 h-3 text-[10px] text-muted" aria-hidden="true">
        {HOUR_MARKS.map((hour) => (
          <span
            key={hour}
            className={cn('absolute', hour > 0 && '-translate-x-1/2')}
            style={{ left: `${(hour / 24) * 100}%` }}
          >
            {hourLabel(hour)}
          </span>
        ))}
        <span className="absolute right-0">{endLabel}</span>
      </div>
      <ul className="sr-only" aria-label={t('track')}>
        {blocks.map((block) => (
          <li key={block.key}>
            {range(block.from, block.to)}
            {block.running ? ` (${t('running')})` : ''}
          </li>
        ))}
      </ul>
    </Surface>
  );
}
