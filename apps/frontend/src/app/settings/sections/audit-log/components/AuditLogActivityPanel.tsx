import { Button, Tabs } from '@heroui/react';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import {
  type ServerDataTableColumn,
  StatusAlert,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { AuditEntryDto, AuditSortField } from '@attraccess/react-query-client';
import { AuditLogFilterState } from '../useAuditLogFilterState';
import { AuditEntriesTable } from './AuditEntriesTable';
import { AuditLogFilters } from './AuditLogFilters';
import en from '../en.json';
import de from '../de.json';

interface AuditLogActivityPanelProps {
  filterState: AuditLogFilterState;
  /** The entry table's columns, from the section, whose sort they define. */
  columns: readonly ServerDataTableColumn<AuditEntryDto, `${AuditSortField}`>[];
  exportError: boolean;
  onInspect: (entry: AuditEntryDto) => void;
}

export function AuditLogActivityPanel({ filterState, columns, exportError, onInspect }: AuditLogActivityPanelProps) {
  const { t } = useTranslations({ en, de });
  const { cursors, setCursors, table, activeFilterCount, clearFilters, activity, appliedFilterError } = filterState;
  const items = activity.data?.items ?? [];
  // Keeps the error of a failed load while the retry fetches again, for the same filters, sort and page only.
  const { isLoading, error: loadError } = useDataTableQuery(activity, {
    errorMessage: { title: t('loadError') },
    resetKey: filterState.filterQuery,
  });
  // The cursor pages in the table's order: oldest first, the next page holds newer events.
  const isOldestFirst = table.sort?.direction === 'ascending';
  return (
    <Tabs.Panel id="activity" className="space-y-5 pt-5">
      {exportError && <StatusAlert status="danger" title={t('exportError')} />}
      {/* A failed refresh keeps the last page on screen (the table shows its error only without rows). */}
      {activity.isError && items.length > 0 && (
        <StatusAlert status="danger" role="alert" title={t('loadError')} data-cy="audit-log-refresh-error">
          <Button size="sm" variant="secondary" isPending={activity.isFetching} onPress={() => void activity.refetch()}>
            {t('retry')}
          </Button>
        </StatusAlert>
      )}
      <AuditEntriesTable
        items={items}
        columns={columns}
        state={table}
        onInspect={onInspect}
        filterForm={
          <AuditLogFilters
            filterState={filterState}
            isRefreshing={activity.isFetching}
            forceOpen={!!appliedFilterError}
          />
        }
        hasActiveFilters={activeFilterCount > 0}
        onClearFilters={clearFilters}
        isLoading={(isLoading || activity.isPending) && !loadError && !appliedFilterError}
        error={
          appliedFilterError
            ? // Retrying cannot fix an invalid filter; the form's Clear button removes it.
              { title: t(appliedFilterError) }
            : // The second case is a failed refresh of an empty page, which must not read as "no entries".
              (loadError ??
              (activity.isError
                ? { title: t('loadError'), onRetry: () => void activity.refetch(), isRetrying: activity.isFetching }
                : null))
        }
      />
      {!appliedFilterError && !loadError && (!activity.isError || items.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
          <p className="text-xs text-muted">
            {t('page')} {cursors.length} · {items.length} {t('eventsOnPage')}
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              isDisabled={cursors.length === 1 || activity.isFetching}
              onPress={() => setCursors((current) => current.slice(0, -1))}
            >
              <ChevronLeftIcon size={16} />
              {t(isOldestFirst ? 'older' : 'newer')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              isDisabled={!activity.data?.nextCursor || activity.isFetching}
              onPress={() => {
                if (activity.data?.nextCursor)
                  setCursors((current) => [...current, activity.data.nextCursor ?? undefined]);
              }}
            >
              {t(isOldestFirst ? 'newer' : 'older')}
              <ChevronRightIcon size={16} />
            </Button>
          </div>
        </div>
      )}
    </Tabs.Panel>
  );
}
