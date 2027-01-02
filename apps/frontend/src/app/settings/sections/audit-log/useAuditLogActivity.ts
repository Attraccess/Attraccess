import {
  type DataTableSort,
  type DataTableState,
  type ServerDataTableColumn,
  useServerTableQuery,
} from '@attraccess/plugins-frontend-ui';
import {
  AuditControllerListResponse,
  AuditEntryDto,
  AuditSortField,
  useAuditControllerList,
} from '@attraccess/react-query-client';
import { type DefaultOptions, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../../hooks/useAuth';
import { AuditFilters, AuditListQuery, filterRequest, filterVocabulary, rejectsEventPrefix } from './audit-log-model';
import { useAuditLogMeta } from './useAuditLogMeta';

/** Applies the client's default retry option, which may be a boolean, a count or a function. */
function defaultRetries(
  retry: NonNullable<DefaultOptions['queries']>['retry'],
  failureCount: number,
  error: unknown,
): boolean {
  // The client's retry function is typed for its default error type, Error; the generated hook reports `unknown`.
  if (typeof retry === 'function') return retry(failureCount, error as Error);
  if (typeof retry === 'number') return failureCount < retry;
  // TanStack Query retries three times when no default is set.
  return retry ?? failureCount < 3;
}

const PHOTO_POLL_MS = 5000;
/** Photos arrive seconds after their entry. An iPad without a connection brings them much later: nobody waits for that. */
const PHOTO_WAIT_MS = 10 * 60_000;

function expectsPhotos({ at, photos }: AuditEntryDto): boolean {
  return !!photos?.some(({ state }) => state === 'waiting') && Date.now() - Date.parse(at) < PHOTO_WAIT_MS;
}

/**
 * One page of the audit log, newest or oldest first by the table's sort (kept in the address), paged by a cursor.
 * Called once, by `useAuditLogFilterState`, so the list and the export button share the query and its sort.
 */
export function useAuditLogActivity({
  applied,
  columns,
  beforeId,
}: {
  applied: AuditFilters;
  columns: readonly ServerDataTableColumn<AuditEntryDto, `${AuditSortField}`>[];
  /** The cursor of the page to show in the given order; the cursors page in the table's order. */
  beforeId: (sort: DataTableSort | undefined) => number | undefined;
}) {
  const { hasPermission } = useAuth();
  const meta = useAuditLogMeta();
  const defaultRetry = useQueryClient().getDefaultOptions().queries?.retry;
  // Applied filters can turn invalid once meta loads; never fall back to an unfiltered list then.
  const parsed = filterRequest(applied, filterVocabulary(meta.data));
  // Paged by a cursor: the table state gives only the sort; this adds the cursor and the page's length.
  const {
    state: table,
    params,
    result: activity,
    tableProps,
  } = useServerTableQuery(useAuditControllerList<AuditControllerListResponse>, {
    columns,
    defaultSort: { column: 'at', direction: 'descending' },
    query: (state: DataTableState): AuditListQuery => ({
      ...parsed.request,
      beforeId: beforeId(state.sort),
      limit: 50,
    }),
    queryOptions: {
      enabled: hasPermission('system.audit.read') && !parsed.error,
      refetchInterval: (query) => !!query.state.data?.items.some(expectsPhotos) && PHOTO_POLL_MS,
      // Each cursor page shows its own loading state rather than the previous page's entries.
      placeholderData: undefined,
      // A rejected prefix stays rejected: retrying only delays the validation message by the retry backoff.
      retry: (failureCount, error) => !rejectsEventPrefix(error) && defaultRetries(defaultRetry, failureCount, error),
      // Nor does asking again on window focus or reconnect; clearing or changing the filter starts a new query.
      refetchOnWindowFocus: (query) => !rejectsEventPrefix(query.state.error),
      refetchOnReconnect: (query) => !rejectsEventPrefix(query.state.error),
    },
    selectRows: (data) => data.items,
  });
  const appliedFilterError = parsed.error ?? (rejectsEventPrefix(activity.error) ? 'invalidEventPrefix' : undefined);
  /**
   * `filterQuery` is the list's query parameters: the applied filters and the table's sort, so an export has the list's
   * rows in the list's order (it sets its own cursor and length); undefined while the filters are invalid.
   */
  const filterQuery = parsed.request && params;
  return { table, activity, loadState: tableProps, appliedFilterError, filterQuery };
}
