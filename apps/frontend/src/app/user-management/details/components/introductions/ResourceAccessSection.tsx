import { useMemo, useState } from 'react';
import { useGetOneUserById, useUserResourceAccessGet } from '@attraccess/react-query-client';
import {
  Button,
  DataTableFilterSelect,
  DataTableLoadError,
  DataTablePagination,
  StatusAlert,
  TableDataLoadingIndicator,
  useDataTableQuery,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { SearchField } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useMinWidth } from '../../../../../hooks/useIsDesktop';
import { HistoryModalLoader } from '../../../../resources/PeopleManagement/HistoryModalLoader';
import {
  buildGroupRows,
  countIntroduced,
  explainResource,
  isIntroduced,
  matchesStatus,
  searchResources,
  STATUS_FILTERS,
  UNGROUPED_ID,
  type IntroductionTargetRef,
  type StatusFilter,
} from './accessModel';
import { EveryResourceNotice } from './EveryResourceNotice';
import { GrantIntroductionsDrawer } from './GrantIntroductionsDrawer';
import { GroupRow } from './GroupRow';
import { SearchResult } from './SearchResult';
import { useUserIntroductionMutations } from './useUserIntroductionMutations';
import { useKeepFocus } from '../useKeepFocus';
import en from './en.json';
import de from './de.json';

const PAGE_SIZE = 10;

/**
 * User management → user: what the person may use, by resource group, with search and granting. Seen with
 * `resources.access.manage` or `resources.update`, changed with `resources.access.manage`.
 */
export function ResourceAccessSection({ userId }: Readonly<{ userId: number }>) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const canManage = hasPermission('resources.access.manage');
  const isPhone = !useMinWidth(768);
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const query = useUserResourceAccessGet({ path: { userId } });
  const { error, isLoading } = useDataTableQuery(query, { resetKey: userId });
  const { grantAll } = useUserIntroductionMutations(userId);

  const statusFilter = {
    id: 'status',
    label: t('statusFilter.label'),
    defaultValue: 'all',
    options: STATUS_FILTERS.map((value) => ({ value, label: t(`statusFilter.${value}`) })),
    'data-cy': 'user-access-status-filter',
  };
  const state = useTableUrlState({ prefix: 'introductions', filters: [statusFilter] });
  const [openIds, setOpenIds] = useState<ReadonlySet<number>>(new Set());
  const [history, setHistory] = useState<IntroductionTargetRef | null>(null);
  const [isGranting, setIsGranting] = useState(false);

  const name = user?.firstName || user?.username || '';
  const access = query.data;
  const allRows = useMemo(() => (access ? buildGroupRows(access) : []), [access]);
  const hasNoIntroductions =
    !!access && !access.resources.some(isIntroduced) && !access.groups.some((group) => group.introduction?.isGranted);
  // The first grant removes the notice with its button.
  useKeepFocus(access && hasNoIntroductions);

  if (!access) {
    return (
      <section className="flex min-w-0 flex-col gap-3" data-cy="user-access-section">
        <h2 className="text-xl font-semibold wrap-anywhere">{t('title', { name })}</h2>
        {error ? <DataTableLoadError error={{ ...error, title: t('loadError') }} data-cy="user-access" /> : null}
        {isLoading ? <TableDataLoadingIndicator /> : null}
      </section>
    );
  }

  const { resources, groups, mayUseEveryResource } = access;
  const introducedCount = countIntroduced(resources);
  // Introducers and maintainers get in without an introduction.
  const isStaff = resources.some((resource) => resource.isIntroducer || resource.isMaintainer);
  const status = state.filters.status as StatusFilter;
  const search = state.query.trim();

  const rows = allRows.filter((row) => matchesStatus(row, status));
  const rowsById = new Map(allRows.map((row) => [row.id, row]));
  // With a search, the status filter keeps the resources of the groups it would show.
  const found = search
    ? searchResources(access, search, t('ungrouped')).filter(
        (resource) =>
          status === 'all' ||
          (resource.groupIds.length ? resource.groupIds : [UNGROUPED_ID]).some((id) => {
            const row = rowsById.get(id);
            return !!row && matchesStatus(row, status);
          }),
      )
    : [];

  const total = search ? found.length : rows.length;
  const page = Math.min(state.page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const pageStart = (page - 1) * PAGE_SIZE;
  const grantButton = (label: string) => (
    <Button variant="primary" onPress={() => setIsGranting(true)} aria-haspopup="dialog" data-cy="user-access-grant">
      <PlusIcon className="size-4" aria-hidden="true" />
      {label}
    </Button>
  );
  const hasSomethingToGrant = resources.length > 0 || groups.length > 0;
  const isEmptyNoticeShown = hasNoIntroductions && !mayUseEveryResource && resources.length > 0;

  let noMatch = 'status';
  if (search) noMatch = status === 'all' ? 'search' : 'searchAndStatus';

  return (
    <section className="flex min-w-0 flex-col gap-4 @container" data-cy="user-access-section">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold wrap-anywhere">{t('title', { name })}</h2>
          <p className="text-sm text-muted" data-cy="user-access-count">
            {t('count', { introduced: introducedCount, total: resources.length })}
          </p>
        </div>
        {canManage && hasSomethingToGrant && !isEmptyNoticeShown
          ? grantButton(t(isPhone ? 'row.grant' : 'grant'))
          : null}
      </div>

      {mayUseEveryResource ? <EveryResourceNotice userId={userId} name={name} /> : null}
      {isEmptyNoticeShown ? (
        <StatusAlert status="default" title={t('empty.title')} data-cy="user-access-empty">
          <span className="flex flex-col items-start gap-2">
            <span>
              {t(isStaff ? 'empty.staffDescription' : 'empty.description', { name })}
              {canManage ? ` ${t('empty.hint')}` : null}
            </span>
            {canManage ? grantButton(t('grant')) : null}
          </span>
        </StatusAlert>
      ) : null}

      {resources.length === 0 ? (
        <p className="text-sm text-muted" data-cy="user-access-no-resources">
          {t('noResources')}
        </p>
      ) : null}

      {hasSomethingToGrant ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <SearchField
              className="min-w-0 flex-1"
              value={state.query}
              onChange={state.setQuery}
              aria-label={t('search')}
              data-cy="user-access-search"
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t('search')} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
            <DataTableFilterSelect
              filter={statusFilter}
              value={status}
              onChange={(value) => state.setFilter('status', value)}
            />
          </div>

          {total === 0 ? (
            <div className="flex flex-col items-center gap-2 py-6" data-cy="user-access-no-match">
              <p className="text-sm text-muted">{t(`noMatch.${noMatch}`)}</p>
              <Button variant="secondary" size="sm" onPress={() => state.clearSearchAndFilters()}>
                {t('noMatch.clear')}
              </Button>
            </div>
          ) : null}

          {search ? (
            <ul className="flex flex-col divide-y divide-separator [&>li]:py-2">
              {found.slice(pageStart, pageStart + PAGE_SIZE).map((resource) => (
                <SearchResult
                  key={resource.id}
                  userId={userId}
                  resource={resource}
                  groups={groups}
                  explanation={explainResource(resource, groups)}
                  onOpenHistory={setHistory}
                />
              ))}
            </ul>
          ) : (
            // The rows share the columns, so the counts line up whatever the actions are.
            <div className="grid grid-cols-[minmax(0,1fr)_auto] md:gap-x-2">
              {rows.slice(pageStart, pageStart + PAGE_SIZE).map((row) => (
                <GroupRow
                  key={row.id}
                  userId={userId}
                  row={row}
                  groups={groups}
                  isOpen={openIds.has(row.id)}
                  onOpenChange={(isOpen) =>
                    setOpenIds((current) => {
                      const next = new Set(current);
                      if (isOpen) next.add(row.id);
                      else next.delete(row.id);
                      return next;
                    })
                  }
                  onOpenHistory={setHistory}
                />
              ))}
            </div>
          )}

          <DataTablePagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={total}
            onPageChange={state.setPage}
            data-cy="user-access-pagination"
          />
        </>
      ) : null}

      {history ? <HistoryModalLoader target={history} userId={userId} isOpen onClose={() => setHistory(null)} /> : null}
      {isGranting ? (
        <GrantIntroductionsDrawer
          introducedGroupIds={
            new Set(
              groups
                .filter((group) => group.introduction?.isGranted && !group.introduction.isRetrainingDue)
                .map((group) => group.id),
            )
          }
          introducedResourceIds={
            new Set(
              resources
                .filter((resource) => resource.introduction?.isGranted && !resource.introduction.isRetrainingDue)
                .map((resource) => resource.id),
            )
          }
          onGrant={grantAll}
          onClose={() => setIsGranting(false)}
        />
      ) : null}
    </section>
  );
}
