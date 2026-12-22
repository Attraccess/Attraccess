import { useRef } from 'react';
import {
  DataTable,
  type DataTableFilter,
  type DataTableState,
  useServerTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  FormSubmissionListItemDto,
  PaginatedFormSubmissionsResponseDto,
  useFormsListSubmissions,
} from '@attraccess/react-query-client';
import { FormSubmissionDrawer } from './FormSubmissionDrawer';
import { useFormSubmissionColumns } from './useFormSubmissionColumns';
import { useSubmissionNavigation } from './useSubmissionNavigation';
import en from '../en.json';
import de from '../de.json';

const PAGE_SIZE = 20;
const URL_PREFIX = 'submissions';
const ALL = 'all';
/** Not prefixed: the resource's forms tab links to `?tab=submissions&resourceId=<id>`. */
const RESOURCE_PARAM = 'resourceId';
/** A row's `data-cy`, also how the drawer finds the row to return focus to. */
const rowDataCy = (submissionId: number) => `form-submission-row-${submissionId}`;

interface FormSubmissionsPanelProps {
  formId: number;
  /** The resources to filter by: those the form reaches now. */
  resources: { id: number; name: string }[];
}

/** The resource the table is filtered by, or none. */
function resourceIdOf(state: DataTableState): number | null {
  return Number(state.filters.resource) || null;
}

/** Submissions of a form across resources, newest first unless sorted, optionally of one resource. */
export function FormSubmissionsPanel({ formId, resources }: Readonly<FormSubmissionsPanelProps>) {
  const { t } = useTranslations({ en, de });
  const panelRef = useRef<HTMLDivElement>(null);
  const resourceFilter = { id: 'resource', urlKey: RESOURCE_PARAM, defaultValue: ALL };
  const columns = useFormSubmissionColumns();
  // Prefixed: the editor keeps its own params (tab) in the address too.
  const { state, tableProps } = useServerTableQuery(useFormsListSubmissions<PaginatedFormSubmissionsResponseDto>, {
    columns,
    prefix: URL_PREFIX,
    defaultSort: { column: 'createdAt', direction: 'descending' },
    filters: [resourceFilter],
    pageSize: PAGE_SIZE,
    path: { formId },
    query: (table) => {
      const filteredId = resourceIdOf(table);
      return filteredId === null ? {} : { resourceId: filteredId };
    },
    errorMessage: { title: t('submissions.loadError') },
  });
  const resourceId = resourceIdOf(state);
  const navigation = useSubmissionNavigation({
    rows: tableProps.rows,
    page: state.page,
    setPage: state.setPage,
    pageSize: PAGE_SIZE,
    total: tableProps.totalItems,
    isLoading: tableProps.isLoading || tableProps.isPlaceholderData,
    isError: tableProps.error != null,
  });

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
    <div ref={panelRef} className="flex flex-col gap-4" data-cy="form-submissions-panel">
      <DataTable<FormSubmissionListItemDto>
        {...tableProps}
        aria-label={t('submissions.tableLabel')}
        columns={columns}
        filters={filters}
        emptyMessage={t('submissions.empty')}
        rowProps={(submission) => ({
          onAction: () => navigation.open(submission),
          'data-cy': rowDataCy(submission.id),
        })}
      />
      <FormSubmissionDrawer
        submission={navigation.submission}
        onClose={navigation.close}
        onPrevious={navigation.previous}
        onNext={navigation.next}
        canPrevious={navigation.canPrevious}
        canNext={navigation.canNext}
        isBusy={navigation.isBusy}
        pendingStep={navigation.pendingStep}
        returnFocusTo={(id) =>
          panelRef.current?.querySelector<HTMLElement>(`[data-cy="${rowDataCy(id)}"]`) ??
          panelRef.current?.querySelector<HTMLElement>('[role="grid"]')
        }
      />
    </div>
  );
}
