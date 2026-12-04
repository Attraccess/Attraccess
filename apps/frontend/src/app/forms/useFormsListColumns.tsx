// Columns of the forms list; name and scope sort on the server
// FEATURE: the forms list sorts and searches across all pages
import { type DataTableColumn, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { PencilIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { FormListItemDto, FormSortField } from '@attraccess/react-query-client';
import { useScopeLabel } from './useScopeLabel';
import { scopeChipColor } from './scopeChipColor';
import en from './en.json';
import de from './de.json';

/** Column ids the forms list API sorts by (`FormSortField`). */
export const FORMS_TABLE_SORT_COLUMNS: readonly `${FormSortField}`[] = ['name', 'scope'];

export function useFormsListColumns(): DataTableColumn<FormListItemDto>[] {
  const { t } = useTranslations({ en, de });
  const scopeLabel = useScopeLabel();
  const navigate = useNavigate();
  return [
    {
      id: 'name',
      header: t('globalList.columns.name'),
      isRowHeader: true,
      sortable: true,
      cell: (form) => <span className="font-medium">{form.name}</span>,
    },
    {
      id: 'scope',
      header: t('globalList.columns.scope'),
      sortable: true,
      cell: (form) => (
        <Chip variant="soft" color={scopeChipColor(form.scope)}>
          {scopeLabel(form.scope, form.resourceName, form.groupName)}
        </Chip>
      ),
    },
    {
      id: 'fields',
      header: t('globalList.columns.fields'),
      cell: (form) => t('globalList.fieldCount', { count: form.fields.length }),
    },
    {
      id: 'appliesTo',
      header: t('globalList.columns.appliesTo'),
      cell: (form) => t('globalList.appliesToCount', { count: form.appliesToResourceCount }),
    },
    {
      id: 'actions',
      header: '',
      isActions: true,
      cell: (form) => (
        <TableRowActions
          itemName={form.name}
          data-cy={`forms-actions-${form.id}`}
          actions={[
            {
              key: 'edit',
              label: t('globalList.editAction'),
              icon: PencilIcon,
              onPress: () => navigate(`/forms/${form.id}`),
              'data-cy': `forms-edit-${form.id}`,
            },
          ]}
        />
      ),
    },
  ];
}
