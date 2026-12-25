// The progress of a running print in the machine list. All rows share one read.
import { useQuery } from '@tanstack/react-query';
import { Chip } from '@heroui/react';
import { fetchOverview } from '../api';
import { usePrinterTranslations } from '../i18n';
import { formatDuration, isRunning } from '../shared/format';

const POLL_MS = 15_000;
export const OVERVIEW_KEY = ['printers', 'overview'] as const;

export function ListRowStatus({ resourceId }: { resourceId: number }) {
  const { t } = usePrinterTranslations();
  const overview = useQuery({
    queryKey: OVERVIEW_KEY,
    queryFn: () => fetchOverview(),
    refetchInterval: POLL_MS,
    retry: false,
  });
  const printer = overview.data?.find((item) => item.resourceId === resourceId);
  if (!printer || !printer.online || !isRunning(printer.state)) return null;
  const parts = [
    printer.progress !== null ? `${Math.round(printer.progress)} %` : t(`state.${printer.state}`),
    printer.remainingSeconds !== null && formatDuration(printer.remainingSeconds),
  ].filter(Boolean);
  return (
    <Chip variant="soft" color={printer.state === 'paused' ? 'warning' : 'accent'} data-cy="printers-row">
      {parts.join(' · ')}
    </Chip>
  );
}
