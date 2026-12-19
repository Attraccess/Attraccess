import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, AlertContent, AlertDescription, Spinner } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { AlertStatusIcon, Button, DataTable } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  FormResourceOverrideDto,
  ResourceApplicableFormDto,
  useResourceFormsDeleteOverride,
  useResourceFormsList,
  useResourceFormsSetOverride,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../components/toastProvider';
import { useFormsTranslations } from '../../../forms/useFormsTranslations';
import { invalidateFormQueries } from '../../../forms/editor/formPayloads';
import { currentOverride, inheritsEverything } from './overrideFlags';
import { useResourceFormsColumns } from './useResourceFormsColumns';

/** The forms that apply to this resource, its own and inherited ones, and how the resource deviates from them. */
export function ResourceFormsTab() {
  const { id } = useParams<{ id: string }>();
  const resourceId = Number(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const { t, tExists } = useFormsTranslations();
  const [savingFormIds, setSavingFormIds] = useState<ReadonlySet<number>>(new Set());

  const {
    data: forms,
    isLoading,
    isError,
  } = useResourceFormsList({ path: { resourceId } }, undefined, {
    enabled: Number.isFinite(resourceId),
  });

  const markSaving = (formId: number, saving: boolean) =>
    setSavingFormIds((current) => {
      const next = new Set(current);
      if (saving) next.add(formId);
      else next.delete(formId);
      return next;
    });
  const mutationOptions = {
    onSuccess: () => {
      toast.success({ title: t('resourceTab.saved') });
      return invalidateFormQueries(queryClient);
    },
    onError: (error: unknown) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
    onSettled: (_data: unknown, _error: unknown, variables: { path: { formId: number } }) =>
      markSaving(variables.path.formId, false),
  };
  const setOverride = useResourceFormsSetOverride(undefined, mutationOptions);
  const deleteOverride = useResourceFormsDeleteOverride(undefined, mutationOptions);

  /** Stores the changed override; one that only inherits is removed instead. */
  const save = (item: ResourceApplicableFormDto, change: Partial<FormResourceOverrideDto>) => {
    const next = { ...currentOverride(item), ...change };
    const path = { resourceId, formId: item.form.id };
    markSaving(item.form.id, true);
    if (inheritsEverything(next)) {
      if (item.override) deleteOverride.mutate({ path });
      else markSaving(item.form.id, false);
      return;
    }
    setOverride.mutate({ path, body: next });
  };

  const columns = useResourceFormsColumns({ resourceId, savingFormIds, onSave: save });

  return (
    <div className="flex flex-col gap-4" data-cy="resource-forms-tab">
      <div className="flex justify-end">
        <Button
          variant="primary"
          onPress={() => navigate(`/forms/new?scope=resource&resourceId=${resourceId}`)}
          data-cy="resource-forms-create-button"
        >
          <PlusIcon className="w-4 h-4" />
          {t('resourceTab.create')}
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10">
          <Spinner color="accent" />
        </div>
      ) : isError ? (
        <Alert status="danger">
          <AlertStatusIcon status="danger" />
          <AlertContent>
            <AlertDescription>{t('resourceTab.loadError')}</AlertDescription>
          </AlertContent>
        </Alert>
      ) : (
        // Rows are edited in place: not sortable.
        <DataTable<ResourceApplicableFormDto>
          aria-label={t('resourceTab.tableLabel')}
          columns={columns}
          rows={forms}
          getRowId={(item) => item.form.id}
          getRowHref={(item) => `/forms/${item.form.id}`}
          dependencies={[savingFormIds]}
          emptyMessage={t('resourceTab.empty')}
        />
      )}
    </div>
  );
}
