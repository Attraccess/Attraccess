import { ModalBody, ModalFooter, ModalHeader, ModalHeading, useOverlayState } from '@heroui/react';
import { Plus } from 'lucide-react';
import {
  ResourceFlowVariableScope,
  ApiError,
  FlowVariableDto,
  UseListFlowVariablesKeyFn,
  useDeleteFlowVariable,
  useListFlowVariables,
  useUpsertFlowVariable,
} from '@attraccess/react-query-client';
import { VariableEditor, EditorMode, VariableFormValues, ValueType } from './editor';
import { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, DataTable, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowVariableColumns } from './useFlowVariableColumns';
import { useToastMessage } from '../../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';

export interface Props {
  resourceId: number;
  children: (open: () => void) => React.ReactNode;
}

export function VariablesModal(props: Props) {
  const { resourceId } = props;
  const { isOpen, open, setOpen, close } = useOverlayState();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const [activeScope, setActiveScope] = useState<ResourceFlowVariableScope>(ResourceFlowVariableScope.RESOURCE);
  const [editor, setEditor] = useState<
    { open: false } | { open: true; mode: EditorMode; initial?: VariableFormValues }
  >({ open: false });

  const { data: variables } = useListFlowVariables({ path: { resourceId } }, undefined, {
    enabled: isOpen,
  });

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({
      queryKey: UseListFlowVariablesKeyFn({ path: { resourceId } }),
    });
  }, [queryClient, resourceId]);

  const upsert = useUpsertFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      toast.success({ title: t('toast.saved.title') });
      setEditor({ open: false });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
  });

  const remove = useDeleteFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      toast.success({ title: t('toast.deleted.title') });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
  });

  const rows = useMemo<FlowVariableDto[]>(() => {
    const all = (variables ?? []) as FlowVariableDto[];
    return all.filter((row) => row.scope === activeScope);
  }, [variables, activeScope]);

  const handleAdd = useCallback(() => {
    setEditor({
      open: true,
      mode: { mode: 'create' },
      initial: {
        scope: activeScope,
        key: '',
        valueType: 'string',
        value: '',
      },
    });
  }, [activeScope]);

  const handleEdit = useCallback((row: FlowVariableDto) => {
    setEditor({
      open: true,
      mode: { mode: 'edit', key: row.key, scope: row.scope },
      initial: {
        scope: row.scope,
        key: row.key,
        valueType: row.valueType as unknown as ValueType,
        value: row.value as unknown,
      },
    });
  }, []);

  const handleSubmit = useCallback(
    (values: VariableFormValues) => {
      upsert.mutate({
        path: { resourceId, scope: values.scope, key: values.key },
        body: { value: values.value as never },
      });
    },
    [upsert, resourceId],
  );

  const handleDelete = useCallback(
    (row: FlowVariableDto) => remove.mutateAsync({ path: { resourceId, scope: row.scope, key: row.key } }),
    [remove, resourceId],
  );

  const rowKey = (row: FlowVariableDto) => `${row.scope}:${row.key}`;
  const columns = useFlowVariableColumns({ onEdit: handleEdit, onDelete: handleDelete });

  return (
    <>
      {props.children(open)}
      <StandardModal isOpen={isOpen} onOpenChange={setOpen} size="lg">
        <ModalHeader className="flex flex-col gap-1">
          <ModalHeading>{t('title')}</ModalHeading>
          <span className="text-sm font-normal text-default-500">{t('subtitle')}</span>
        </ModalHeader>
        <ModalBody>
          {editor.open ? (
            <VariableEditor
              mode={editor.mode}
              initial={editor.initial}
              isSaving={upsert.isPending}
              onCancel={() => setEditor({ open: false })}
              onSubmit={handleSubmit}
            />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-row items-center justify-between gap-3 flex-wrap">
                <div className="flex flex-row gap-2">
                  <Button
                    variant={activeScope === ResourceFlowVariableScope.RESOURCE ? 'primary' : 'ghost'}
                    onPress={() => setActiveScope(ResourceFlowVariableScope.RESOURCE)}
                  >
                    {t('tabs.resource')}
                  </Button>
                  <Button
                    variant={activeScope === ResourceFlowVariableScope.GLOBAL ? 'primary' : 'ghost'}
                    onPress={() => setActiveScope(ResourceFlowVariableScope.GLOBAL)}
                  >
                    {t('tabs.global')}
                  </Button>
                </div>
                <Button variant="primary" onPress={handleAdd}>
                  <Plus className="h-4 w-4" />
                  {t('actions.add')}
                </Button>
              </div>

              <DataTable<FlowVariableDto>
                aria-label={t('title')}
                columns={columns}
                rows={rows}
                getRowId={rowKey}
                emptyMessage={t('table.empty')}
              />
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onPress={close}>
            {t('actions.close')}
          </Button>
        </ModalFooter>
      </StandardModal>
    </>
  );
}
