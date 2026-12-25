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

const ROWS = { small: 2, medium: 4, large: 8 } as const;
const POLL_MS = 15_000;

const rank = (printer: OverviewEntry) => (printer.online && isRunning(printer.state) ? 0 : printer.online ? 1 : 2);

export function PrintersWidget({ size = 'medium', isPreview }: Partial<DashboardWidgetRenderProps>) {
  const { t, language } = usePrinterTranslations();
  const overview = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview(),
    refetchInterval: isPreview ? false : POLL_MS,
  });
  if (overview.isError) return <p className="pr:text-sm pr:text-danger">{errorText(overview.error, language)}</p>;
  if (!overview.data) return <Spinner />;
  if (overview.data.length === 0) return <p className="pr:text-sm pr:text-muted">{t('widget.empty')}</p>;
  const sorted = [...overview.data].sort((a, b) => rank(a) - rank(b) || a.resourceName.localeCompare(b.resourceName));
  const shown = sorted.slice(0, ROWS[size]);
  const rest = sorted.length - shown.length;

  return (
    <ul className={`pr:grid pr:gap-3 ${size === 'large' ? 'pr:sm:grid-cols-2' : ''}`} data-cy="printers-widget">
      {shown.map((printer) => {
        const running = printer.online && isRunning(printer.state);
        return (
          <li key={printer.printerId} className="pr:flex pr:min-w-0 pr:flex-col pr:gap-1">
            <div className="pr:flex pr:items-center pr:justify-between pr:gap-2">
              <Link className="pr:truncate pr:text-sm pr:font-medium" to={`/resources/${printer.resourceId}`}>
                {printer.resourceName}
              </Link>
              <StateChip online={printer.online} state={printer.state} />
            </div>
            {running && printer.progress !== null && (
              <div className="pr:flex pr:items-center pr:gap-2">
                <ProgressBar className="pr:flex-1" aria-label={printer.resourceName} value={printer.progress}>
                  <ProgressBar.Track>
                    <ProgressBar.Fill />
                  </ProgressBar.Track>
                </ProgressBar>
                <span className="pr:text-xs pr:text-muted">
                  {Math.round(printer.progress)} %
                  {printer.remainingSeconds !== null && ` · ${formatDuration(printer.remainingSeconds)}`}
                </span>
              </div>
            )}
          </li>
        );
      })}
      {rest > 0 && <li className="pr:text-xs pr:text-muted">{t('widget.more', { count: rest })}</li>}
    </ul>
  );
}
