// Dashboard: the printers of the machines the person may see, what runs first.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ProgressBar, Spinner } from '@heroui/react';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import { fetchOverview, type OverviewEntry } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { formatDuration, isRunning } from '../shared/format';
import { StateChip } from '../shared/StateChip';
import { OVERVIEW_KEY } from '../machine/ListRowStatus';

/** The tile has a fixed height; what does not fit in spite of this scrolls. */
const ROWS = { small: 2, medium: 2, large: 6 } as const;
const POLL_MS = 15_000;

const rank = (printer: OverviewEntry) => (printer.online && isRunning(printer.state) ? 0 : printer.online ? 1 : 2);

export function PrintersWidget({ size = 'medium', isPreview }: Partial<DashboardWidgetRenderProps>) {
  const { t, language } = usePrinterTranslations();
  const overview = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview(),
    refetchInterval: isPreview ? false : POLL_MS,
  });
  // Asked again every few seconds: what was read last stays while one read fails.
  if (!overview.data)
    return overview.isError ? (
      <p className="pr:text-sm pr:text-danger">{errorText(overview.error, language)}</p>
    ) : (
      <Spinner />
    );
  if (overview.data.length === 0) return <p className="pr:text-sm pr:text-muted">{t('widget.empty')}</p>;
  const sorted = [...overview.data].sort((a, b) => rank(a) - rank(b) || a.resourceName.localeCompare(b.resourceName));
  const shown = sorted.slice(0, ROWS[size]);
  const rest = sorted.length - shown.length;

  return (
    <div className="pr:@container pr:flex pr:min-h-0 pr:flex-1 pr:flex-col pr:gap-1" data-cy="printers-widget">
      <ul className="pr:grid pr:min-h-0 pr:content-start pr:gap-2 pr:overflow-y-auto pr:@lg:grid-cols-2">
        {shown.map((printer) => {
          const running = printer.online && isRunning(printer.state);
          // A narrow tile gives the name a line of its own and leaves the bar out.
          return (
            <li
              key={printer.printerId}
              className="pr:grid pr:min-w-0 pr:grid-cols-[minmax(0,1fr)_auto] pr:items-center pr:gap-x-2 pr:gap-y-1"
            >
              <Link
                className="pr:col-span-2 pr:truncate pr:text-sm pr:font-medium pr:@3xs:col-span-1"
                to={`/resources/${printer.resourceId}`}
              >
                {printer.resourceName}
              </Link>
              <span className="pr:justify-self-start pr:@3xs:justify-self-end">
                <StateChip online={printer.online} state={printer.state} />
              </span>
              {running && printer.progress !== null && (
                <>
                  <ProgressBar
                    className="pr:hidden pr:@3xs:grid"
                    aria-label={printer.resourceName}
                    value={printer.progress}
                  >
                    <ProgressBar.Track>
                      <ProgressBar.Fill />
                    </ProgressBar.Track>
                  </ProgressBar>
                  <span className="pr:justify-self-end pr:text-xs pr:text-muted">
                    {Math.round(printer.progress)} %
                    {printer.remainingSeconds !== null && ` · ${formatDuration(printer.remainingSeconds)}`}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {overview.isError && <p className="pr:shrink-0 pr:text-xs pr:text-warning">{t('common.notUpdated')}</p>}
      {rest > 0 && <p className="pr:shrink-0 pr:text-xs pr:text-muted">{t('widget.more', { count: rest })}</p>}
    </div>
  );
}
