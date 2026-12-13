import { useCallback, useMemo } from 'react';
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
import { dayBounds, dayPct, finishedBlocks, finishedIds, hourMarks, runningBlocks } from '../model/todayBlocks';
import de from '../todayStrip.de.json';
import en from '../todayStrip.en.json';

const DAY_MS = 24 * 3600_000;
/** The narrowest block still visible, in % of the day. */
const MIN_BLOCK_PCT = 0.4;

/**
 * Today's sessions of this resource as blocks on a 24 hour track, with a "now" line. Finished sessions are fetched once
 * (and again when a session starts, ends or is taken over, and at midnight); the running ones grow live. It carries no
 * names: the history endpoint already redacts by access, and the strip shows what it gets.
 *
 * The clock tick only moves the now line and the running blocks, with `transform` (composited): the finished blocks,
 * hour labels and their texts are worked out once per day and answer.
 */
export function TodayStrip({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const { level } = useMotionLevel();
  const queryClient = useQueryClient();
  // Continuous at Full (1 s, eased linearly); a step every minute otherwise.
  const now = useNow(level === 'full' ? 1000 : 60_000);
  const formatTime = useDateTimeFormatter({ showDate: false });

  const dayKey = dayBounds(now).start.getTime();
  const day = useMemo(() => dayBounds(new Date(dayKey)), [dayKey]);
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

  const range = useCallback((from: Date, to: Date) => `${formatTime(from)}–${formatTime(to)}`, [formatTime]);

  // Once per day and history answer, not per tick.
  const finished = useMemo(() => {
    const rows = history?.data ?? [];
    const blocks = finishedBlocks(rows, day).map((block) => ({ ...block, label: range(block.from, block.to) }));
    return { blocks, ids: finishedIds(rows) };
  }, [history, day, range]);
  const marks = useMemo(() => {
    const [midnight, ...rest] = hourMarks(day);
    const end = rest.pop();
    const midnightLabel = String(formatTime(midnight.at));
    return {
      midnight: midnightLabel,
      inner: rest.map((mark) => ({ ...mark, label: formatTime(mark.at) })),
      end: /^0?0[:.]00/.test(midnightLabel) ? '24:00' : formatTime(end?.at),
    };
  }, [day, formatTime]);

  const activeSessions = active?.usages ?? (active?.usage ? [active.usage] : []);
  const running = runningBlocks(activeSessions, now, user?.id, finished.ids);
  const nowPct = dayPct(day, now.getTime());

  return (
    <Surface variant="transparent" className="rounded-xl border border-separator p-3" data-cy="today-strip">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-medium">{t('title')}</span>
        <span className="text-muted" data-cy="today-strip-count">
          {t('sessions', { count: finished.blocks.length + running.length })}
        </span>
      </div>
      <div className="relative h-7 rounded-md bg-surface-secondary" aria-hidden="true">
        {finished.blocks.map((block) => (
          <span
            key={block.key}
            title={block.label}
            className="absolute inset-y-1 rounded-sm bg-accent/35"
            style={{
              left: `${block.startPct}%`,
              width: `${Math.max(block.endPct - block.startPct, MIN_BLOCK_PCT)}%`,
            }}
          />
        ))}
        {running.map((block) => {
          // A layer from the start to the end of the day; the fill inside slides out to now, clipped by the layer.
          const room = 100 - block.startPct;
          const share = room > 0 ? Math.min(1, Math.max(block.endPct - block.startPct, MIN_BLOCK_PCT) / room) : 1;
          return (
            <span
              // Keyed on the day: at midnight the block starts over instead of sliding back.
              key={`${block.key}:${dayKey}`}
              className="pointer-events-none absolute inset-y-1 right-0 overflow-hidden rounded-sm"
              style={{ left: `${block.startPct}%` }}
            >
              <span
                title={range(block.from, block.to)}
                className={cn(
                  'motion-creep pointer-events-auto block h-full w-full rounded-sm',
                  block.mine ? 'bg-accent' : 'bg-warning',
                )}
                style={{ transform: `translateX(${((share - 1) * 100).toFixed(3)}%)` }}
              />
            </span>
          );
        })}
        {/* The now line rides a layer as wide as the track, moved by its own width's share of the day. The clip keeps
            the layer from widening the page; its margin leaves room for the dot at either end. */}
        <span className="pointer-events-none absolute -inset-x-1 -inset-y-1 overflow-x-clip">
          <span
            // Keyed on the day: at midnight the line starts at the left instead of sweeping back over the track.
            key={dayKey}
            className="motion-creep absolute inset-x-1 inset-y-0"
            style={{ transform: `translateX(${nowPct.toFixed(3)}%)` }}
            data-cy="today-strip-now"
          >
            <span className="absolute inset-y-0.5 left-0 w-px bg-foreground">
              <span className="absolute -left-[3px] -top-[3px] size-[7px] rounded-full bg-foreground" />
            </span>
          </span>
        </span>
      </div>
      {/* Each label sits at its own local time, measured in the day's real length (DST days have 23 or 25 hours). */}
      <div className="relative mt-1 h-3 text-[10px] text-muted" aria-hidden="true">
        <span className="absolute left-0">{marks.midnight}</span>
        {marks.inner.map((mark) => (
          <span key={mark.hour} className="absolute -translate-x-1/2" style={{ left: `${mark.pct}%` }}>
            {mark.label}
          </span>
        ))}
        <span className="absolute right-0">{marks.end}</span>
      </div>
      <ul className="sr-only" aria-label={t('track')}>
        {finished.blocks.map((block) => (
          <li key={block.key}>{block.label}</li>
        ))}
        {running.map((block) => (
          <li key={block.key}>
            {range(block.from, block.to)} ({t('running')})
          </li>
        ))}
      </ul>
    </Surface>
  );
}
