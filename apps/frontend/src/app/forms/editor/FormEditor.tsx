import { PageHeader, TabsListContainer, useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { Tab, TabList, TabPanel, Tabs } from '@heroui/react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  FormResponseDto,
  FormScope,
  UseFormsGetOneKeyFn,
  UseFormsListResourcesKeyFn,
  useFormsCreate,
  useFormsDelete,
  useFormsListResources,
  useFormsUpdate,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { EditableForm } from '../types';
import { FormEditorBody } from './FormEditorBody';
import { FormSubmissionsPanel } from './FormSubmissionsPanel';
import {
  EMPTY_FORM,
  buildRequestBody,
  invalidateFormQueries,
  sanitizeFormPayload,
  toEditableForm,
} from './formPayloads';
import { useFormsTranslations } from '../useFormsTranslations';

type EditorTab = 'form' | 'submissions';

/** The form a create starts from: `?scope=resource&resourceId=N` preselects the resource it was opened from. */
function initialForm(searchParams: URLSearchParams): EditableForm {
  const resourceId = Number(searchParams.get('resourceId'));
  if (searchParams.get('scope') === FormScope.RESOURCE && Number.isInteger(resourceId) && resourceId > 0) {
    return { ...EMPTY_FORM, scope: FormScope.RESOURCE, resourceId, fields: [] };
  }
  return { ...EMPTY_FORM, fields: [] };
}

interface AppliedResourcesState {
  data?: unknown[];
  isFetching: boolean;
  isPaused: boolean;
  isError: boolean;
}

/**
 * How many resources the form reaches, or undefined when that is unknown: until a refresh succeeds the list may be
 * from before the last change of the scope.
 */
function knownResourceCount({ data, isFetching, isPaused, isError }: AppliedResourcesState) {
  return isFetching || isPaused || isError ? undefined : data?.length;
}

interface FormEditorProps {
  /** The loaded form being edited; absent while creating. */
  stored?: FormResponseDto;
}

/**
 * The editor of one form: its values, save and delete, where it applies and its submissions. Its state belongs to that
 * form, so render it with a key per form.
 */
export function FormEditor({ stored }: Readonly<FormEditorProps>) {
  const [searchParams, setSearchParams] = useSearchParams();
  const isCreateMode = !stored;
  const numericFormId = stored?.id ?? 0;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const { t, tExists } = useFormsTranslations();

  const appliedResourcesQuery = useFormsListResources({ path: { formId: numericFormId } }, undefined, {
    enabled: !isCreateMode,
  });
  const { data: appliedResources } = appliedResourcesQuery;
  const appliedResourcesState = useDataTableQuery(appliedResourcesQuery);
  const appliedResourceCount = knownResourceCount(appliedResourcesQuery);
  const formName = stored?.name ?? '';

  const [form, setForm] = useState<EditableForm>(() => (stored ? toEditableForm(stored) : initialForm(searchParams)));

  const tab: EditorTab = !isCreateMode && searchParams.get('tab') === 'submissions' ? 'submissions' : 'form';
  const updateSearch = (changes: Record<string, string | null>) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );

  // The initial state covers the first load; this takes over a newer server copy after a save or background refresh.
  useEffect(() => {
    if (stored) {
      setForm(toEditableForm(stored));
    }
  }, [stored]);

  const onError = (error: unknown) =>
    toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });

  const createForm = useFormsCreate(undefined, {
    onSuccess: async (data) => {
      toast.success({ title: t('editor.createSuccess') });
      await invalidateFormQueries(queryClient);
      navigate(`/forms/${data.id}`, { replace: true });
    },
    onError,
  });

  const updateForm = useFormsUpdate(undefined, {
    onSuccess: async () => {
      toast.success({ title: t('editor.updateSuccess') });
      await invalidateFormQueries(queryClient);
    },
    onError,
  });

  const deleteForm = useFormsDelete(undefined, {
    onSuccess: async () => {
      toast.success({ title: t('editor.deleteSuccess') });
      // Leave first and drop this form's own queries: refetching them would answer 404 and briefly show the
      // deleted-form view before the list.
      navigate('/forms', { replace: true });
      const path = { formId: numericFormId };
      queryClient.removeQueries({ queryKey: UseFormsGetOneKeyFn({ path }) });
      queryClient.removeQueries({ queryKey: UseFormsListResourcesKeyFn({ path }) });
      await invalidateFormQueries(queryClient);
    },
    onError,
  });

  const hasUnsavedChanges = useMemo(() => {
    if (!stored) {
      return form.fields.length > 0 || form.name !== '';
    }
    const normalize = (value: EditableForm) => JSON.stringify(sanitizeFormPayload(value));
    return normalize(form) !== normalize(toEditableForm(stored));
  }, [form, stored]);

  const handleSave = async () => {
    if (form.fields.some((field) => !field.name.trim())) {
      toast.error({ title: t('editor.validation.missingFieldName') });
      return;
    }

    const payload = buildRequestBody(form);
    if (isCreateMode) {
      await createForm.mutateAsync({ body: payload });
      return;
    }

    await updateForm.mutateAsync({ path: { formId: numericFormId }, body: payload });
  };

  const editor = (
    <FormEditorBody
      form={form}
      setForm={setForm}
      appliesTo={isCreateMode ? undefined : { resources: appliedResources, ...appliedResourcesState }}
      hasUnsavedChanges={hasUnsavedChanges}
      isSaving={createForm.isPending || updateForm.isPending}
      onSave={handleSave}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isCreateMode ? t('editor.createTitle') : t('editor.editTitle', { formName })}
        backTo="/forms"
        actions={[
          {
            key: 'delete',
            label: t('editor.delete'),
            variant: 'destructive',
            isHidden: isCreateMode,
            dataCy: 'form-editor-delete-button',
            onPress: () => deleteForm.mutateAsync({ path: { formId: numericFormId } }),
            confirm: {
              title: t('editor.deleteConfirmTitle', { formName }),
              // Every resource the form reaches, switched-off ones included: a delete removes it from all of them.
              message:
                appliedResourceCount === undefined
                  ? t('editor.deleteConfirmDescriptionUnknown')
                  : appliedResourceCount
                    ? t('editor.deleteConfirmDescription', { count: appliedResourceCount })
                    : t('editor.deleteConfirmDescriptionNone'),
              cancelLabel: t('editor.deleteCancel'),
              'data-cy': 'form-editor-delete-dialog',
              confirmDataCy: 'form-editor-delete-confirm',
            },
          },
        ]}
      />

      {isCreateMode ? (
        editor
      ) : (
        <Tabs
          selectedKey={tab}
          onSelectionChange={(key) => updateSearch({ tab: key === 'submissions' ? 'submissions' : null })}
          className="w-full"
        >
          <TabsListContainer>
            <TabList aria-label={t('editor.editTitle', { formName })}>
              <Tab id="form" data-cy="form-editor-form-tab">
                <Tabs.Indicator />
                {t('editor.tabs.form')}
              </Tab>
              <Tab id="submissions" data-cy="form-editor-submissions-tab">
                <Tabs.Indicator />
                {t('editor.tabs.submissions')}
              </Tab>
            </TabList>
          </TabsListContainer>
          <TabPanel id="form" className="pt-4">
            {editor}
          </TabPanel>
          <TabPanel id="submissions" className="pt-4">
            <FormSubmissionsPanel
              formId={numericFormId}
              resources={(appliedResources ?? []).map((resource) => ({
                id: resource.resourceId,
                name: resource.resourceName,
              }))}
            />
          </TabPanel>
        </Tabs>
      )}
    </div>
  );
}
