import { Chip } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import {
  DataTable,
  DataTableColumn,
  DataTableErrorState,
  I18nTransComponent,
  TableRowActions,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { LicenseKeyDto } from '@attraccess/react-query-client';
import { LicenseKeyLimits } from './LicenseKeyLimits';
import { useModuleName } from '../../../../../components/licenseRefusal/useModuleName';
import { LicenseKeyStatus } from './LicenseKeyStatus';
import { limitValue } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

/** Managed and development keys stand out from the ones entered by hand. */
function sourceColor(source: LicenseKeyDto['source']) {
  if (source === 'managed') return 'accent';
  if (source === 'development') return 'warning';
  return 'default';
}

interface LicenseKeyTableProps {
  /** In the order the keys were added; undefined while loading or after a failed load. */
  licenseKeys: LicenseKeyDto[] | undefined;
  isLoading: boolean;
  error: DataTableErrorState | null;
  /** Runs after the user confirmed; rejects to keep the confirmation open. */
  onRemove: (id: string) => Promise<unknown>;
}

export function LicenseKeyTable({ licenseKeys, isLoading, error, onRemove }: Readonly<LicenseKeyTableProps>) {
  const { t } = useTranslations({ en, de });
  const moduleName = useModuleName();
  const moduleList = (modules: string[]) => modules.map(moduleName).join(', ');

  // On narrow screens the modules and limits columns are hidden, so that the status stays in view; the first column
  // lists them instead.
  const columns: DataTableColumn<LicenseKeyDto>[] = [
    {
      id: 'key',
      header: t('columns.key'),
      isRowHeader: true,
      sortable: true,
      sortValue: (licenseKey) => t(`kind.${licenseKey.kind}`),
      cell: (licenseKey) => (
        <div className="flex flex-col">
          <span className="flex flex-wrap items-center gap-2">
            {t(`kind.${licenseKey.kind}`)}
            <Chip size="sm" variant="soft" color={sourceColor(licenseKey.source)}>
              {t(`source.${licenseKey.source}`)}
            </Chip>
          </span>
          <span className="font-mono text-xs text-muted">{licenseKey.id}</span>
          {licenseKey.source === 'managed' && (
            <span className="text-xs text-muted" data-cy={`license-key-managed-${licenseKey.id}`}>
              {t('source.managedHint')}
            </span>
          )}
          {licenseKey.source === 'development' && (
            <span className="text-xs text-muted" data-cy={`license-key-development-${licenseKey.id}`}>
              <I18nTransComponent
                t={t}
                i18nKey="source.developmentHint"
                components={{
                  command: <code className="whitespace-nowrap">pnpm serve --license</code>,
                  remove: <code className="whitespace-nowrap">pnpm dev:license --license=none</code>,
                }}
              />
            </span>
          )}
          {licenseKey.valid && (
            <>
              <span className="mt-1 text-xs sm:hidden">{moduleList(licenseKey.modules)}</span>
              <div className="mt-1 text-xs text-muted lg:hidden">
                <LicenseKeyLimits usageLimits={licenseKey.usageLimits} />
              </div>
            </>
          )}
        </div>
      ),
    },
    {
      id: 'modules',
      header: t('columns.modules'),
      className: 'hidden sm:table-cell',
      sortable: true,
      sortValue: (licenseKey) => moduleList(licenseKey.modules),
      cell: (licenseKey) => moduleList(licenseKey.modules) || '—',
    },
    {
      id: 'limits',
      header: t('columns.limits'),
      className: 'hidden lg:table-cell',
      sortable: true,
      // By the user limit; unlimited ranks highest, and a key that sets none (or is invalid) has no value.
      sortValue: (licenseKey) =>
        licenseKey.valid && 'users' in licenseKey.usageLimits
          ? (limitValue(licenseKey.usageLimits['users']) ?? Number.MAX_SAFE_INTEGER)
          : undefined,
      cell: (licenseKey) =>
        licenseKey.valid && Object.keys(licenseKey.usageLimits).length > 0 ? (
          <LicenseKeyLimits usageLimits={licenseKey.usageLimits} />
        ) : (
          '—'
        ),
    },
    {
      id: 'status',
      header: t('columns.status'),
      sortable: true,
      sortValue: (licenseKey) => t(licenseKey.valid ? 'status.valid' : 'status.invalid'),
      cell: (licenseKey) => <LicenseKeyStatus licenseKey={licenseKey} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      // A managed key has no action: the license server removes it; a development key goes with
      // `pnpm serve --license=none` (the hints sit in the first column).
      cell: (licenseKey) =>
        licenseKey.source === 'managed' || licenseKey.source === 'development' ? null : (
          <TableRowActions
            itemName={`${t(`kind.${licenseKey.kind}`)} ${licenseKey.id}`}
            actions={[
              {
                key: 'remove',
                label: t('remove.action'),
                icon: Trash2,
                tone: 'danger',
                onPress: () => onRemove(licenseKey.id),
                confirm: {
                  title: t('remove.title'),
                  message: (
                    <span className="flex flex-col gap-2">
                      <span className="font-medium">
                        {t('remove.target', { kind: t(`kind.${licenseKey.kind}`), id: licenseKey.id })}
                      </span>
                      <span>
                        {t(licenseKeys?.length === 1 ? 'remove.messageLast' : 'remove.message')}{' '}
                        {/* The community key needs no copy: the community button adds it again. */}
                        {t(licenseKey.kind === 'nonProfit' ? 'remove.addCommunityAgain' : 'remove.keepCopy')}
                      </span>
                    </span>
                  ),
                  confirmDataCy: 'license-key-remove-confirm',
                },
                'data-cy': `license-key-remove-${licenseKey.id}`,
              },
            ]}
          />
        ),
    },
  ];

  return (
    <DataTable
      aria-label={t('tableLabel')}
      columns={columns}
      rows={licenseKeys}
      // The same key can be stored by hand and delivered by the license server, so the id alone is not unique.
      getRowId={(licenseKey) => `${licenseKey.source}:${licenseKey.id}`}
      urlPrefix="licenses"
      isLoading={isLoading}
      loadingLabel={t('loading')}
      error={error}
      emptyMessage={t('empty')}
    />
  );
}
