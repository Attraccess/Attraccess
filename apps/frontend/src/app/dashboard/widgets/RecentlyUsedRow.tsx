import { Link } from '@heroui/react';
import { GrowRow, useTranslations, useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import type { RecentlyUsedResourceDto } from '@attraccess/react-query-client';
import { RecentlyUsedStartButton } from './RecentlyUsedStartButton';
import { formatRelativeTime } from './relativeTime';
import de from './de.json';
import en from './en.json';

/**
 * One recently used resource: its name (one tap opens it) with when it was last used, and on the right Start where
 * the API says the user may start the machine right now, or a hint while they already run it. Doors only link. Start
 * never shrinks and the left side truncates, so the two cannot overlap; on small tiles, and in rows narrower than
 * about 18rem, Start shows only its icon.
 */
export function RecentlyUsedRow({
  entry,
  size,
  leaving,
  entering,
  now,
  isStarting,
  onStart,
}: Readonly<{
  entry: RecentlyUsedResourceDto;
  size: DashboardWidgetRenderProps['size'];
  leaving: boolean;
  entering: boolean;
  /** The widget's clock, so "5 minutes ago" moves on while the dashboard stays open. */
  now: Date;
  isStarting: boolean;
  /** Runs the start flow; left out in the gallery preview, where Start does nothing. */
  onStart?: () => void;
}>) {
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  const { resource } = entry;
  const showLastUsed = size !== 'small';
  const lastUsed = showLastUsed && formatRelativeTime(new Date(entry.lastUsedAt), language, now);
  // A small tile has no room beside the name: the hint takes the line that medium and large use for the time.
  const hintBelowName = size === 'small';
  const inUseHint = entry.inUseByMe && (
    <span
      className={hintBelowName ? 'truncate text-xs text-muted' : 'shrink-0 text-xs text-muted'}
      data-cy="dashboard-recently-used-in-use"
    >
      {t('recently-used.inUseByYou')}
    </span>
  );

  return (
    <GrowRow leaving={leaving} entering={entering} className="@container py-0.5" data-cy="dashboard-recently-used-row">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <Link
            href={`/resources/${resource.id}`}
            className="block min-w-0 max-w-full truncate text-sm font-medium leading-tight"
          >
            {resource.name}
          </Link>
          {showLastUsed && (
            <span className="truncate text-xs text-muted" data-cy="dashboard-recently-used-last-used">
              {lastUsed ? t('recently-used.lastUsed', { time: lastUsed }) : t('recently-used.lastUsedJustNow')}
            </span>
          )}
          {hintBelowName && inUseHint}
        </div>
        {!hintBelowName && inUseHint}
        {entry.canStart && !entry.inUseByMe && (
          <RecentlyUsedStartButton
            name={resource.name}
            isIconOnly={size === 'small'}
            isPending={isStarting}
            onPress={onStart}
          />
        )}
      </div>
    </GrowRow>
  );
}
