import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { DataTable, toApiSort, useTableUrlState, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  FormSubmissionListItemDto,
  FormSubmissionSortField,
  PaginatedFormSubmissionsResponseDto,
  SortDirection,
  useFormsListSubmissions,
} from '@attraccess/react-query-client';
import { Select } from '../../../components/select';
import { FORM_SUBMISSIONS_TABLE_SORT_COLUMNS, useFormSubmissionColumns } from './useFormSubmissionColumns';
import en from '../en.json';
import de from '../de.json';

const PAGE_SIZE = 20;
const URL_PREFIX = 'submissions';
/**
 * The URL param of the submissions page. The owner of the resource filter drops it in the same address change as the
 * filter, so a new filter starts on its first page; two separate updates in one event would overwrite each other.
 */
export const FORM_SUBMISSIONS_PAGE_PARAM = `${URL_PREFIX}.page`;
const ALL = 'all';

interface FormSubmissionsPanelProps {
  formId: number;
  /** The resources to filter by: those the form reaches now. */
  resources: { id: number; name: string }[];
  resourceId: number | null;
  /** Changes the filter and drops `FORM_SUBMISSIONS_PAGE_PARAM` from the address. */
  onResourceIdChange: (resourceId: number | null) => void;
}

/** Submissions of a form across resources, newest first unless sorted, optionally of one resource. */
export function FormSubmissionsPanel({
  formId,
  resources,
  resourceId,
  onResourceIdChange,
}: Readonly<FormSubmissionsPanelProps>) {
  const { t } = useTranslations({ en, de });
  // Prefixed: the editor keeps its own params (tab, resourceId) in the address too.
  const table = useTableUrlState({
    prefix: URL_PREFIX,
    defaultSort: { column: 'createdAt', direction: 'descending' },
    sortableColumns: FORM_SUBMISSIONS_TABLE_SORT_COLUMNS,
  });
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

  // A filtered resource the form no longer reaches still has history; keep it selectable.
  const filterItems = [
    { key: ALL, label: t('submissions.allResources') },
    ...resources.map((resource) => ({ key: String(resource.id), label: resource.name, textValue: resource.name })),
    ...(resourceId !== null && !resources.some((resource) => resource.id === resourceId)
      ? [{ key: String(resourceId), label: `#${resourceId}` }]
      : []),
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
        toolbar={
          <div className="w-full sm:max-w-xs">
            <Select
              label={t('submissions.resourceFilter')}
              value={resourceId === null ? ALL : String(resourceId)}
              onChange={(key) => onResourceIdChange(key === ALL ? null : Number(key))}
              items={filterItems}
              data-cy="form-submissions-resource-filter"
            />
          </div>
        }
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        error={isError ? { title: t('submissions.loadError') } : null}
        emptyMessage={t('submissions.empty')}
      />
    </div>
  );
}
