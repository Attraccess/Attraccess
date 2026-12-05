import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import {
  DataTable,
  type DataTableFilter,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  FormSubmissionListItemDto,
  FormSubmissionSortField,
  PaginatedFormSubmissionsResponseDto,
  SortDirection,
  useFormsListSubmissions,
} from '@attraccess/react-query-client';
import { FORM_SUBMISSIONS_TABLE_SORT_COLUMNS, useFormSubmissionColumns } from './useFormSubmissionColumns';
import en from '../en.json';
import de from '../de.json';

const PAGE_SIZE = 20;
const URL_PREFIX = 'submissions';
const ALL = 'all';
/** Not prefixed: the resource's forms tab links to `?tab=submissions&resourceId=<id>`. */
const RESOURCE_PARAM = 'resourceId';

interface FormSubmissionsPanelProps {
  formId: number;
  /** The resources to filter by: those the form reaches now. */
  resources: { id: number; name: string }[];
}

/** Submissions of a form across resources, newest first unless sorted, optionally of one resource. */
export function FormSubmissionsPanel({ formId, resources }: Readonly<FormSubmissionsPanelProps>) {
  const { t } = useTranslations({ en, de });
  const resourceFilter = { id: 'resource', urlKey: RESOURCE_PARAM, defaultValue: ALL };
  // Prefixed: the editor keeps its own params (tab) in the address too.
  const table = useTableUrlState({
    prefix: URL_PREFIX,
    defaultSort: { column: 'createdAt', direction: 'descending' },
    sortableColumns: FORM_SUBMISSIONS_TABLE_SORT_COLUMNS,
    filters: [resourceFilter],
  });
  const resourceId = Number(table.filters.resource) || null;
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggle = (id: number) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const columns = useFormSubmissionColumns({ expanded, onToggle: toggle });
  const { data, isLoading, isError, isPlaceholderData } = useFormsListSubmissions<PaginatedFormSubmissionsResponseDto>(
    {
      path: { formId },
      query: {
        page: table.page,
        limit: PAGE_SIZE,
        ...(resourceId === null ? {} : { resourceId }),
        ...toApiSort<FormSubmissionSortField, SortDirection>(table.sort),
      },
    },
    undefined,
    { placeholderData: keepPreviousData },
  );

  const filters: DataTableFilter<FormSubmissionListItemDto>[] = [
    {
      ...resourceFilter,
      label: t('submissions.resourceFilter'),
      options: [
        { value: ALL, label: t('submissions.allResources') },
        ...resources.map((resource) => ({ value: String(resource.id), label: resource.name })),
        // A filtered resource the form no longer reaches still has history; keep it selectable.
        ...(resourceId !== null && !resources.some((resource) => resource.id === resourceId)
          ? [{ value: String(resourceId), label: `#${resourceId}` }]
          : []),
      ],
      'data-cy': 'form-submissions-resource-filter',
    },
  ];

  return (
    <div className="flex flex-col gap-4" data-cy="form-submissions-panel">
      <DataTable<FormSubmissionListItemDto>
        aria-label={t('submissions.tableLabel')}
        columns={columns}
        rows={data?.data ?? []}
        mode="server"
        state={table}
        totalItems={data?.total ?? 0}
        pageSize={PAGE_SIZE}
        dependencies={[expanded]}
        filters={filters}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        error={isError ? { title: t('submissions.loadError') } : null}
        emptyMessage={t('submissions.empty')}
      />
    </div>
  );
}
