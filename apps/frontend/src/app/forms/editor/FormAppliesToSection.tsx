import { Chip } from '@heroui/react';
import { DataTable, DataTableColumn, useTranslations, type DataTableErrorState } from '@attraccess/plugins-frontend-ui';
import type { FormAppliedResourceDto } from '@attraccess/react-query-client';
import en from '../en.json';
import de from '../de.json';

export interface FormAppliesToSectionProps {
  /** `undefined` while loading or after a failed load. */
  resources: FormAppliedResourceDto[] | undefined;
  isLoading: boolean;
  error: DataTableErrorState | null;
}

/** The resources a saved form reaches by its scope, with their switch-off and override state. */
export function FormAppliesToSection({ resources, isLoading, error }: Readonly<FormAppliesToSectionProps>) {
  const { t } = useTranslations({ en, de });
  const active = (resources ?? []).filter((resource) => !resource.disabled).length;
  const switchedOff = (resources?.length ?? 0) - active;
  const requiredAt = (resource: FormAppliedResourceDto) =>
    (
      [
        ['isRequiredOnResourceUsageStart', 'appliesTo.badges.start'],
        ['isRequiredOnResourceUsageTakeOver', 'appliesTo.badges.takeover'],
        ['isRequiredOnResourceUsageEnd', 'appliesTo.badges.end'],
        ['isRequiredOnResourceUsageProjectSwitch', 'appliesTo.badges.projectSwitch'],
        ['isRequiredOnResourceUsageProjectReassign', 'appliesTo.badges.projectReassign'],
      ] as const
    )
      .filter(([flag]) => resource.effective[flag])
      .map(([, key]) => t(key));

  const columns: DataTableColumn<FormAppliedResourceDto>[] = [
    {
      id: 'resource',
      header: t('appliesTo.resource'),
      isRowHeader: true,
      cell: (resource) => resource.resourceName,
    },
    {
      id: 'state',
      header: t('appliesTo.state'),
      cell: (resource) => (
        <div className="flex flex-wrap gap-1">
          {resource.disabled && (
            <Chip color="default" variant="soft">
              {t('appliesTo.disabled')}
            </Chip>
          )}
          {!resource.disabled && resource.override && (
            <Chip color="accent" variant="soft">
              {t('appliesTo.overridden')}
            </Chip>
          )}
          {!resource.disabled && !resource.override && (
            <span className="text-sm text-muted">{t('appliesTo.inherited')}</span>
          )}
        </div>
      ),
    },
    {
      id: 'effective',
      header: t('appliesTo.effective'),
      cell: (resource) => (resource.disabled ? '–' : requiredAt(resource).join(', ') || '–'),
    },
  ];

  return (
    <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200" data-cy="form-editor-applies-to">
      <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
        {resources ? t('appliesTo.title', { count: active }) : t('appliesTo.heading')}
        {switchedOff > 0 && ` · ${t('appliesTo.switchedOff', { count: switchedOff })}`}
      </h3>
      {/* In the order the API resolves the scope; a short, read-only list. */}
      <DataTable<FormAppliedResourceDto>
        aria-label={t('appliesTo.tableLabel')}
        columns={columns}
        rows={resources}
        isLoading={isLoading}
        error={error}
        getRowId={(resource) => resource.resourceId}
        getRowHref={(resource) => `/resources/${resource.resourceId}/forms`}
        emptyMessage={t('appliesTo.empty')}
      />
    </section>
  );
}
