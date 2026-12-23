// Turns a server-paged table's URL state into the params of a generated list query and its result into table props
// FEATURE: server tables sort, search and page across all rows without hand-built queries
import {
  hashKey,
  keepPreviousData,
  type QueryKey,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { sortableColumnIds } from './sortableColumnIds';
import { toApiSort } from './toApiSort';
import type {
  DataTableErrorState,
  DataTableFilterSpec,
  DataTableSortDirection,
  DataTableState,
  ServerDataTableColumn,
} from './types';
import { useKeptQueryError } from './useKeptQueryError';
import { useTableUrlState } from './useTableUrlState';

/** The client options of a generated query hook: `path` and `query` params among others. */
export interface ServerTableClientOptions {
  path?: unknown;
  query?: unknown;
}

/** The options of a generated query hook besides its key and function, such as `enabled` or `refetchInterval`. */
export type ServerTableQueryOptions<TData, TError> = Omit<UseQueryOptions<TData, TError>, 'queryKey' | 'queryFn'>;

/** A generated list query hook: `useX(clientOptions, queryKey?, queryOptions?)`. */
export type ServerTableQueryHook<TClientOptions, TData, TError> = (
  clientOptions: TClientOptions,
  queryKey?: undefined,
  options?: ServerTableQueryOptions<TData, TError>,
) => UseQueryResult<TData, TError>;

/** The query params of the client options. */
export type ServerTableQueryParams<TClientOptions> = TClientOptions extends { query?: infer Q }
  ? NonNullable<Q>
  : never;

/** The API's sort fields (`sortBy`) as strings; the ids a sortable column may have. */
export type ServerTableSortField<TClientOptions> =
  ServerTableQueryParams<TClientOptions> extends { sortBy?: infer F } ? `${Extract<NonNullable<F>, string>}` : never;

type PathOf<TClientOptions> = TClientOptions extends { path?: infer P } ? P : never;

type DefaultRow<TData> = TData extends { data?: readonly (infer R)[] | null } ? (R extends object ? R : never) : never;

/** The page's own query params; the hook adds page, limit, search and sort. */
type ExtraQuery<TClientOptions> = Partial<ServerTableQueryParams<TClientOptions>>;

export interface UseServerTableQueryOptions<TClientOptions, TData, TError, TRow extends object> {
  /**
   * The table's columns; the URL's sort may name only those marked `sortable`, and their ids must be the API's sort
   * fields. Needed on the first render, before any data loaded, or the URL's sort falls back to `defaultSort`.
   */
  columns: readonly ServerDataTableColumn<TRow, ServerTableSortField<TClientOptions>>[];
  /** Prefixes the URL params when a page has several tables. */
  prefix?: string;
  /** The sort shown when the URL has none; the API's natural order. Its column is one of the API's sort fields. */
  defaultSort?: { column: ServerTableSortField<TClientOptions>; direction: DataTableSortDirection };
  /** The table's filters; pass the same list to `DataTable`. Read their values from the `state` of `query`. */
  filters?: readonly DataTableFilterSpec[];
  /**
   * Rows per page, sent as `limit` with `page`. Leave it out for a list without pages, e.g. one paged by a cursor:
   * then only the sort (and the search) is sent, and the caller adds its own paging params to `query`.
   */
  pageSize?: number;
  /** `false`: the page shows its own pager. The params still carry page and limit, but the table shows no pager. */
  pagination?: boolean;
  /**
   * Sends the debounced search text as `search`, trimmed and left out when blank (`sendEmpty`: sent as `''`).
   * Off by default, for endpoints that take no search; show the field with `DataTable`'s `search` prop.
   */
  search?: boolean | { sendEmpty?: boolean };
  /** The request's path params. */
  path?: PathOf<TClientOptions>;
  /** The page's own query params, e.g. a filter's value from `state.filters`; page, limit, search and sort win. */
  query?: ExtraQuery<TClientOptions> | ((state: DataTableState) => ExtraQuery<TClientOptions>);
  /**
   * Passed to the query hook, e.g. `enabled` or `refetchInterval`. Unless `placeholderData` is set, the shown rows stay
   * while the next page loads, as with `keepPreviousData`, but not when the `path` changed.
   */
  queryOptions?: ServerTableQueryOptions<TData, TError>;
  /**
   * The rows of the response; `data.data` by default. Selected again only when the data or this function changes, so
   * a function that reads other values should be stable (`useCallback`), or the rows are new on every render.
   */
  selectRows?: (data: TData) => readonly TRow[];
  /** The number of rows across all pages; `data.total` by default. Stable, like `selectRows`. */
  selectTotal?: (data: TData) => number | undefined;
  /** Title and description of the table's error state; the retry comes from the query. */
  errorMessage?: Pick<DataTableErrorState, 'title' | 'description'>;
}

/** The `DataTable` props of a server-paged table, ready to spread: `<DataTable {...tableProps} columns={…} />`. */
export interface ServerTableProps<TRow extends object> {
  mode: 'server';
  state: DataTableState;
  /** Undefined until a response arrived, so a failed request keeps the page instead of treating it as empty. */
  rows: readonly TRow[] | undefined;
  totalItems: number;
  pageSize?: number;
  isLoading: boolean;
  isPlaceholderData: boolean;
  error: DataTableErrorState | null;
}

export interface ServerTableQuery<TData, TError, TRow extends object, TParams = unknown> {
  /** Sort, search, filters and page of the table, kept in the URL. */
  state: DataTableState;
  /** The query params sent: the page's own with page, limit, search and sort, e.g. to export the same rows. */
  params: TParams;
  /** The query hook's result, e.g. for `refetch` or fields besides the rows. */
  result: UseQueryResult<TData, TError>;
  tableProps: ServerTableProps<TRow>;
}

/**
 * The path params in a generated hook's query key, `[name, clientOptions]` as `@7nohe/openapi-react-query-codegen`
 * builds it; undefined for a key without them. A hook with another key shape then keeps no rows across a load.
 */
function pathInKey(queryKey: QueryKey): unknown {
  const clientOptions = queryKey.find(
    (part): part is ServerTableClientOptions => typeof part === 'object' && part !== null && 'query' in part,
  );
  return clientOptions?.path;
}

/**
 * Keeps the shown rows while the next page, sort, search or filter loads, but not when the path changed: those rows
 * belong to another entity (another user's transactions, another project's history) and must not stand in for its rows.
 */
function keepRowsOfSamePath(path: unknown) {
  return <T>(previousData: T | undefined, previousQuery: { queryKey: QueryKey } | undefined): T | undefined =>
    previousQuery && hashKey([pathInKey(previousQuery.queryKey) ?? null]) === hashKey([path ?? null])
      ? previousData
      : undefined;
}

function defaultRows<TRow>(data: unknown): readonly TRow[] {
  return (data as { data?: readonly TRow[] | null }).data ?? [];
}

function defaultTotal(data: unknown): number | undefined {
  return (data as { total?: number }).total;
}

/** Page, limit, search and sort of the table's state as API query params. */
function managedParams(
  state: DataTableState,
  options: Pick<UseServerTableQueryOptions<unknown, unknown, unknown, object>, 'pageSize' | 'search'>,
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (options.pageSize !== undefined) {
    params.page = state.page;
    params.limit = options.pageSize;
  }
  if (options.search) {
    const search = state.debouncedQuery.trim();
    const sendEmpty = typeof options.search === 'object' && options.search.sendEmpty;
    if (search || sendEmpty) params.search = search;
  }
  return { ...params, ...toApiSort(state.sort) };
}

/**
 * One server-paged table: keeps sort, search, filters and page in the URL (`useTableUrlState`), sends them with the
 * page's own params to a generated list query, keeps the shown rows while the next page loads, and returns the
 * `DataTable` props: rows, total, loading, placeholder data, and an error with a retry. A page past the end moves to
 * the last page (the table does this in server mode with a `pageSize`). Any table prop can still be overridden.
 *
 * Pass the generated hook with its response type, e.g. `useFindMany<FindManyResponse>`: TypeScript cannot infer the
 * type arguments of a generic hook passed as a value, and the API's sort fields come from its query type.
 *
 * @example
 * const columns = useUserColumns(); // ServerDataTableColumn<User, `${UserSortField}`>[]
 * const { tableProps } = useServerTableQuery(useFindMany<FindManyResponse>, { columns, pageSize: 10, search: true });
 * return <DataTable {...tableProps} aria-label={t('users')} columns={columns} search />;
 */
export function useServerTableQuery<
  TClientOptions extends ServerTableClientOptions,
  TData,
  TError,
  TRow extends object = DefaultRow<TData>,
>(
  useQuery: ServerTableQueryHook<TClientOptions, TData, TError>,
  options: UseServerTableQueryOptions<TClientOptions, TData, TError, TRow>,
): ServerTableQuery<TData, TError, TRow, ServerTableQueryParams<TClientOptions>> {
  const state = useTableUrlState({
    prefix: options.prefix,
    defaultSort: options.defaultSort,
    filters: options.filters,
    sortableColumns: sortableColumnIds(options.columns),
  });
  const extraQuery = typeof options.query === 'function' ? options.query(state) : options.query;
  const params = { ...extraQuery, ...managedParams(state, options) } as ServerTableQueryParams<TClientOptions>;
  const clientOptions = {
    ...(options.path === undefined ? {} : { path: options.path }),
    query: params,
  } as TClientOptions;
  const queryOptions: ServerTableQueryOptions<TData, TError> = {
    // Without path params every response is of the same list.
    placeholderData: options.path === undefined ? keepPreviousData : keepRowsOfSamePath(options.path),
    ...options.queryOptions,
  };
  const result = useQuery(clientOptions, undefined, queryOptions);
  const { data } = result;
  const selectRows = options.selectRows ?? defaultRows<TRow>;
  const selectTotal = options.selectTotal ?? defaultTotal;
  const rows = useMemo(() => (data === undefined ? undefined : selectRows(data)), [data, selectRows]);
  const totalItems = useMemo(() => (data === undefined ? undefined : selectTotal(data)), [data, selectTotal]);
  // A retry of a failed page keeps its error and Retry; placeholder rows of another page do not stand in for it.
  const keptError = useKeptQueryError(
    result.error,
    data !== undefined && !result.isPlaceholderData,
    // Built the same way every render, so its JSON is a stable identity of the request.
    JSON.stringify([options.path ?? null, params]),
  );
  const isRetryingKeptError = keptError != null && !result.isError;

  return {
    state,
    params,
    result,
    tableProps: {
      mode: 'server',
      state,
      rows: isRetryingKeptError ? undefined : rows,
      totalItems: (isRetryingKeptError ? undefined : totalItems) ?? 0,
      ...(options.pageSize !== undefined && options.pagination !== false ? { pageSize: options.pageSize } : {}),
      // Offline, a first load is paused: that is not an empty list.
      isLoading: (result.isLoading || (data === undefined && result.isPaused)) && !isRetryingKeptError,
      isPlaceholderData: result.isPlaceholderData && !isRetryingKeptError,
      error:
        result.isError || isRetryingKeptError
          ? {
              ...options.errorMessage,
              onRetry: () => void result.refetch(),
              isRetrying: result.isFetching || result.isPaused,
            }
          : null,
    },
  };
}
