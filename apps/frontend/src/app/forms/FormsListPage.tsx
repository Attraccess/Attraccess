import { Navigate, useNavigate } from 'react-router-dom';
import { PlusIcon } from 'lucide-react';
import {
  DataTable,
  type DataTableFilter,
  PageHeader,
  useServerTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { FormListItemDto, FormScope, PaginatedFormsResponseDto, useFormsList } from '@attraccess/react-query-client';
import { useAuth } from '../../hooks/useAuth';
import { useFormsListColumns } from './useFormsListColumns';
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
  const columns = useFormsListColumns();
  // Keeps the rows, and the focus in the search field, while another page, search or sort loads.
  const { tableProps } = useServerTableQuery(useFormsList<PaginatedFormsResponseDto>, {
    columns,
    defaultSort: { column: 'name', direction: 'ascending' },
    filters,
    pageSize: PAGE_SIZE,
    search: true,
    // Only a known scope reaches the API; anything else from a hand-edited address lists every form.
    query: (state) => {
      const scope = SCOPES.find((value) => value === state.filters.scope);
      return scope ? { scope } : {};
    },
    errorMessage: { title: t('globalList.loadError') },
  });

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
        {...tableProps}
        aria-label={t('globalList.tableLabel')}
        data-cy="forms-table"
        columns={columns}
        getRowHref={(form) => `/forms/${form.id}`}
        search={{ placeholder: t('globalList.searchPlaceholder') }}
        filters={filters}
        emptyMessage={t('globalList.empty')}
      />
    </div>
  );
}
