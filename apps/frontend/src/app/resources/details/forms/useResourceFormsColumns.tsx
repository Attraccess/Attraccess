// Columns of a resource's forms tab: the form, its source, the on/off switch, the per-action overrides and actions
// FEATURE: a resource can switch off or override the forms that apply to it
import { useNavigate } from 'react-router-dom';
import { Chip } from '@heroui/react';
import { InboxIcon, PencilIcon } from 'lucide-react';
import { DataTableColumn, LabeledSwitch, TableRowActions } from '@attraccess/plugins-frontend-ui';
import { FormResourceOverrideDto, FormScope, ResourceApplicableFormDto } from '@attraccess/react-query-client';
import { useScopeLabel } from '../../../forms/useScopeLabel';
import { useFormsTranslations } from '../../../forms/useFormsTranslations';
import { scopeChipColor } from '../../../forms/scopeChipColor';
import { OverrideSelect } from './OverrideSelect';
import { OVERRIDE_FLAGS, fromChoice } from './overrideFlags';

interface ResourceFormsColumnsOptions {
  resourceId: number;
  savingFormIds: ReadonlySet<number>;
  onSave: (item: ResourceApplicableFormDto, change: Partial<FormResourceOverrideDto>) => void;
}

/** Unsortable: each row is edited in place. */
export function useResourceFormsColumns({ resourceId, savingFormIds, onSave }: ResourceFormsColumnsOptions) {
  const navigate = useNavigate();
  const { t } = useFormsTranslations();
  const scopeLabel = useScopeLabel();

  const sourceLabel = (item: ResourceApplicableFormDto) =>
    item.source === FormScope.RESOURCE ? t('scope.resource') : scopeLabel(item.source, null, item.groupName);

  const columns: DataTableColumn<ResourceApplicableFormDto>[] = [
    {
      id: 'name',
      header: t('resourceTab.columns.name'),
      isRowHeader: true,
      className: 'px-2',
      cell: (item) => <span className="font-medium">{item.form.name}</span>,
    },
    {
      id: 'source',
      header: t('resourceTab.columns.source'),
      className: 'px-2',
      cell: (item) => (
        <Chip variant="soft" color={scopeChipColor(item.source)} data-cy={`resource-form-source-${item.form.id}`}>
          {sourceLabel(item)}
        </Chip>
      ),
    },
    {
      id: 'enabled',
      header: t('resourceTab.columns.enabled'),
      className: 'px-2',
      cell: (item) => (
        <LabeledSwitch
          aria-label={t('resourceTab.toggle', { name: item.form.name })}
          isSelected={!item.disabled}
          isDisabled={savingFormIds.has(item.form.id)}
          onChange={(enabled) => onSave(item, { disabled: !enabled })}
          data-cy={`resource-form-toggle-${item.form.id}`}
        />
      ),
    },
    ...OVERRIDE_FLAGS.map(([action, flag]): DataTableColumn<ResourceApplicableFormDto> => ({
      id: action,
      header: t(`resourceTab.columns.${action}`),
      className: 'px-2',
      cell: (item) => (
        <OverrideSelect
          item={item}
          action={action}
          flag={flag}
          isDisabled={item.disabled || savingFormIds.has(item.form.id)}
          onChange={(choice) => onSave(item, { [flag]: fromChoice(choice) })}
        />
      ),
    })),
    {
      // Pinned: the table scrolls below 1440 px and the row menu must stay in reach.
      id: 'actions',
      header: null,
      isActions: true,
      className: 'px-2',
      cell: (item) => (
        <TableRowActions
          itemName={item.form.name}
          data-cy={`resource-form-actions-${item.form.id}`}
          actions={[
            {
              key: 'edit',
              label: t('resourceTab.editAction'),
              icon: PencilIcon,
              onPress: () => navigate(`/forms/${item.form.id}`),
              'data-cy': `resource-form-edit-${item.form.id}`,
            },
            {
              key: 'submissions',
              label: t('resourceTab.submissionsAction'),
              icon: InboxIcon,
              onPress: () => navigate(`/forms/${item.form.id}?tab=submissions&resourceId=${resourceId}`),
              'data-cy': `resource-form-submissions-${item.form.id}`,
            },
          ]}
        />
      ),
    },
  ];
  return columns;
}
