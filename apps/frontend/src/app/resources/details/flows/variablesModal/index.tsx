import { ModalBody, ModalFooter, ModalHeader, ModalHeading, useOverlayState } from '@heroui/react';
import { Plus } from 'lucide-react';
import { ResourceFlowVariableScope, FlowVariableDto } from '@attraccess/react-query-client';
import { VariableEditor, EditorMode, VariableFormValues, ValueType } from './editor';
import { useCallback, useMemo, useState } from 'react';
import type { ApiError } from '@attraccess/react-query-client';
import {
  Button,
  DataTable,
  DataTableSelectFilter,
  StandardModal,
  useDataTableQuery,
  useLocalTableState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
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

const ALL_SCOPES = 'all';

export function VariablesModal(props: Props) {
  const { owner } = props;
  const { isOpen, open, setOpen, close } = useOverlayState();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const scopes = availableScopes(owner);

  const [editor, setEditor] = useState<
    { open: false } | { open: true; mode: EditorMode; initial?: VariableFormValues }
  >({ open: false });

  const apiError = useCallback(
    (error: ApiError) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' }),
    [toast, t, tExists],
  );
  const { variables, query, save, remove, isSaving } = useFlowOwnerVariables(owner, isOpen, {
    onSaved: () => {
      toast.success({ title: t('toast.saved.title') });
      setEditor({ open: false });
    },
    onDeleted: () => toast.success({ title: t('toast.deleted.title') }),
    onError: apiError,
  });

  const loadState = useDataTableQuery(query, {
    errorMessage: { title: t('table.loadError') },
    resetKey: owner,
  });

  const rows = useMemo(() => (variables ?? []) as FlowVariableDto[], [variables]);
  const takenKeys = useMemo(() => new Set(rows.map((row) => `${row.scope}:${row.key}`)), [rows]);

  const filters = useMemo<DataTableSelectFilter<FlowVariableDto>[]>(
    () => [
      {
        id: 'scope',
        label: t('table.scope'),
        defaultValue: ALL_SCOPES,
        options: [
          { value: ALL_SCOPES, label: t('filter.all') },
          ...scopes.map((scope) => ({ value: scope, label: t(`tabs.${scope}`) })),
        ],
        matches: (row, value) => row.scope === value,
      },
    ],
    [scopes, t],
  );
  const tableState = useLocalTableState({ filters });
  const shownScope = tableState.filters.scope;

  const handleAdd = useCallback(() => {
    setEditor({
      open: true,
      mode: { mode: 'create' },
      initial: {
        // A narrowed table adds to the scope it shows; otherwise to the flow's own variables.
        scope: shownScope === ALL_SCOPES ? ResourceFlowVariableScope.FLOW : (shownScope as ResourceFlowVariableScope),
        key: '',
        valueType: 'string',
        value: '',
      },
    });
  }, [shownScope]);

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
      // The new variable must show up, so a table narrowed to another scope shows all of them again.
      if (shownScope !== ALL_SCOPES && shownScope !== values.scope) tableState.setFilter('scope', ALL_SCOPES);
      save(values.scope, values.key, values.value);
    },
    [save, shownScope, tableState],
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
              takenKeys={takenKeys}
              onCancel={() => setEditor({ open: false })}
              onSubmit={handleSubmit}
            />
          ) : (
            <div className="flex flex-col gap-3">
              <DataTable<FlowVariableDto>
                aria-label={t('title')}
                columns={columns}
                rows={rows}
                getRowId={rowKey}
                rowProps={(row) => ({ onAction: () => handleEdit(row) })}
                state={tableState}
                search
                filters={filters}
                toolbar={
                  <Button variant="primary" onPress={handleAdd}>
                    <Plus className="h-4 w-4" />
                    {t('actions.add')}
                  </Button>
                }
                isLoading={loadState.isLoading}
                // The second case is a failed refresh of an empty list, which must not read as "no variables".
                error={
                  loadState.error ??
                  (query.isError
                    ? { title: t('table.loadError'), onRetry: () => void query.refetch(), isRetrying: query.isFetching }
                    : null)
                }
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
