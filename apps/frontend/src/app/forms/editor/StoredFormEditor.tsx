import { PageHeader, DataTableLoadError, useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useFormsGetOne, useFormsListSubmissions } from '@attraccess/react-query-client';
import { DeletedFormSubmissions } from '../DeletedFormSubmissions';
import { NotFound } from '../../not-found';
import { useFormsTranslations } from '../useFormsTranslations';
import { FormEditor } from './FormEditor';

const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;

/**
 * Loads an existing form and only then shows its editor: without the stored values there is nothing to edit, save or
 * delete.
 */
export function StoredFormEditor({ formId }: Readonly<{ formId: number }>) {
  const { t } = useFormsTranslations();
  const formQuery = useFormsGetOne({ path: { formId } });
  // The API answers 404 for a deleted form but still lists its submissions; an unknown id has neither.
  const isFormMissing = statusOf(formQuery.error) === 404;
  // Dropped with `isFormMissing`, so asking again for a deleted form does not show its 404 as a load error.
  const { error: loadError } = useDataTableQuery(formQuery, {
    resetKey: isFormMissing,
    errorMessage: { title: t('editor.loadError') },
  });
  const { data: deletedFormSubmissions, isLoading: isLoadingDeletedForm } = useFormsListSubmissions(
    { path: { formId }, query: { page: 1, limit: 1 } },
    undefined,
    { enabled: isFormMissing },
  );

  if (isFormMissing && !isLoadingDeletedForm) {
    return deletedFormSubmissions ? <DeletedFormSubmissions formId={formId} /> : <NotFound />;
  }

  if (!isFormMissing && formQuery.data) {
    return <FormEditor stored={formQuery.data} />;
  }

  if (!isFormMissing && loadError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('editor.fallbackTitle')} backTo="/forms" />
        <DataTableLoadError error={loadError} data-cy="form-editor" />
      </div>
    );
  }

  return (
    <div className="flex justify-center py-10">
      <Spinner color="accent" />
    </div>
  );
}
