import { ModalBody, ModalFooter, ModalHeader, ModalHeading, useOverlayState } from '@heroui/react';
import { Plus } from 'lucide-react';
import { ResourceFlowVariableScope, FlowVariableDto } from '@attraccess/react-query-client';
import { VariableEditor, EditorMode, VariableFormValues, ValueType } from './editor';
import { useCallback, useMemo, useState } from 'react';
import type { ApiError } from '@attraccess/react-query-client';
import { Button, DataTable, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowVariableColumns } from './useFlowVariableColumns';
import { useFlowOwnerVariables } from './useFlowOwnerVariables';
import type { FlowOwner } from '../flowOwner';
import { useToastMessage } from '../../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';

export interface Props {
  /** The flow whose variables are shown: its own, its resource's (resource flows only) and the global ones. */
  owner: FlowOwner;
  children: (open: () => void) => React.ReactNode;
}

/** A global flow has no resource of its own, so no resource variables. */
export function availableScopes(owner: FlowOwner): ResourceFlowVariableScope[] {
  return owner.kind === 'resource'
    ? [ResourceFlowVariableScope.FLOW, ResourceFlowVariableScope.RESOURCE, ResourceFlowVariableScope.GLOBAL]
    : [ResourceFlowVariableScope.FLOW, ResourceFlowVariableScope.GLOBAL];
}

export function VariablesModal(props: Props) {
  const { owner } = props;
  const { isOpen, open, setOpen, close } = useOverlayState();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const scopes = availableScopes(owner);

  const [activeScope, setActiveScope] = useState<ResourceFlowVariableScope>(ResourceFlowVariableScope.FLOW);
  const [editor, setEditor] = useState<
    { open: false } | { open: true; mode: EditorMode; initial?: VariableFormValues }
  >({ open: false });

  const apiError = useCallback(
    (error: ApiError) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' }),
    [toast, t, tExists],
  );
  const { variables, save, remove, isSaving } = useFlowOwnerVariables(owner, isOpen, {
    onSaved: () => {
      toast.success({ title: t('toast.saved.title') });
      setEditor({ open: false });
    },
    onDeleted: () => toast.success({ title: t('toast.deleted.title') }),
    onError: apiError,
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
      save(values.scope, values.key, values.value);
    },
    [save],
  );

  const handleDelete = useCallback((row: FlowVariableDto) => remove(row.scope, row.key), [remove]);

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
              isSaving={isSaving}
              scopes={scopes}
              onCancel={() => setEditor({ open: false })}
              onSubmit={handleSubmit}
            />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-row items-center justify-between gap-3 flex-wrap">
                <div className="flex flex-row gap-2">
                  {scopes.map((scope) => (
                    <Button
                      key={scope}
                      variant={activeScope === scope ? 'primary' : 'ghost'}
                      onPress={() => setActiveScope(scope)}
                    >
                      {t(`tabs.${scope}`)}
                    </Button>
                  ))}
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
