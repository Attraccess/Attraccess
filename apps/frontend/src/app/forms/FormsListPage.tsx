import { Navigate, useNavigate } from 'react-router-dom';
import { keepPreviousData } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import {
  DataTable,
  type DataTableFilter,
  PageHeader,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  FormListItemDto,
  FormScope,
  PaginatedFormsResponseDto,
  FormSortField,
  SortDirection,
  useFormsList,
} from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { FORMS_TABLE_SORT_COLUMNS, useFormsListColumns } from './useFormsListColumns';
import en from './en.json';
import de from './de.json';

const PAGE_SIZE = 25;
const ALL = 'all';
const SCOPES = [FormScope.RESOURCE, FormScope.GROUP, FormScope.GLOBAL];

/** Every form, of any scope, with where it applies; sorted, searched and paged by the server. */
export function FormsListPage() {
  const { hasPermission } = useAuth();
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const filters: DataTableFilter<FormListItemDto>[] = [
    {
      id: 'scope',
      label: t('globalList.scopeFilter'),
      defaultValue: ALL,
      options: [
        { value: ALL, label: t('globalList.allScopes') },
        ...SCOPES.map((value) => ({
          value,
          label: t(`scope.${value}`),
        })),
      ],
      'data-cy': 'forms-scope-filter',
    },
  ];
  const table = useTableUrlState({
    defaultSort: { column: 'name', direction: 'ascending' },
    sortableColumns: FORMS_TABLE_SORT_COLUMNS,
    filters,
  });
  // Only a known scope reaches the API; anything else from a hand-edited address lists every form.
  const scope = SCOPES.find((value) => value === table.filters.scope) ?? null;
  const columns = useFormsListColumns();
  const search = table.debouncedQuery.trim();

  const { data, isLoading, isError, isPlaceholderData } = useFormsList<PaginatedFormsResponseDto>(
    {
      query: {
        page: table.page,
        limit: PAGE_SIZE,
        ...(scope ? { scope } : {}),
        ...(search ? { search } : {}),
        ...toApiSort<FormSortField, SortDirection>(table.sort),
      },
    },
    undefined,
    // Keeps the rows, and the focus in the search field, while another page, search or sort loads.
    { placeholderData: keepPreviousData },
  );

  if (!hasPermission('resources.update')) {
    return <Navigate to="/" />;
  }

  return (
    <div data-cy="forms-page" className="flex flex-col gap-4">
      <PageHeader
        title={t('globalList.title')}
        subtitle={t('globalList.subtitle')}
        actions={[
          {
            key: 'create-form',
            label: t('globalList.create'),
            icon: <PlusIcon size={16} />,
            variant: 'primary',
            onPress: () => navigate('/forms/new'),
            dataCy: 'forms-create-button',
          },
        ]}
      />

      <DataTable<FormListItemDto>
        aria-label={t('globalList.tableLabel')}
        data-cy="forms-table"
        columns={columns}
        rows={data?.data ?? []}
        getRowHref={(form) => `/forms/${form.id}`}
        mode="server"
        state={table}
        totalItems={data?.total ?? 0}
        pageSize={PAGE_SIZE}
        search={{ placeholder: t('globalList.searchPlaceholder') }}
        filters={filters}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        error={isError ? { title: t('globalList.loadError') } : null}
        emptyMessage={t('globalList.empty')}
      />
    </div>
  );
}
