import { Chip } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import {
  DataTable,
  DataTableColumn,
  DataTableErrorState,
  TableRowActions,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { LicenseKeyDto } from '@attraccess/react-query-client';
import { licenseReasonText } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

const KNOWN_LIMITS = ['users', 'resources'];

/** A missing limit, 0 and -1 mean unlimited; so does the API's null for an infinite one. */
const limitValue = (limit: unknown) => (typeof limit === 'number' && limit > 0 ? limit : undefined);

interface LicenseKeyTableProps {
  /** In the order the keys were added; undefined while loading or after a failed load. */
  licenseKeys: LicenseKeyDto[] | undefined;
  isLoading: boolean;
  error: DataTableErrorState | null;
  /** Runs after the user confirmed; rejects to keep the confirmation open. */
  onRemove: (id: string) => Promise<unknown>;
}

export function LicenseKeyTable({ licenseKeys, isLoading, error, onRemove }: Readonly<LicenseKeyTableProps>) {
  const { t, tExists } = useTranslations({ en, de });

  const limitsOf = (usageLimits: Record<string, unknown>) =>
    [...new Set([...KNOWN_LIMITS, ...Object.keys(usageLimits)])].map((name) => {
      const label = tExists(`limits.${name}`) ? t(`limits.${name}`) : name;
      return { name, text: `${label}: ${limitValue(usageLimits[name]) ?? t('limits.unlimited')}` };
    });

  const columns: DataTableColumn<LicenseKeyDto>[] = [
    {
      id: 'key',
      header: t('columns.key'),
      isRowHeader: true,
      sortable: true,
      sortValue: (licenseKey) => t(`kind.${licenseKey.kind}`),
      cell: (licenseKey) => (
        <div className="flex flex-col">
          <span>{t(`kind.${licenseKey.kind}`)}</span>
          <span className="font-mono text-xs text-muted">{licenseKey.id}</span>
        </div>
      ),
    },
    {
      id: 'modules',
      header: t('columns.modules'),
      sortable: true,
      sortValue: (licenseKey) => licenseKey.modules.join(', '),
      cell: (licenseKey) => licenseKey.modules.join(', ') || '—',
    },
    {
      id: 'limits',
      header: t('columns.limits'),
      sortable: true,
      // By the user limit; unlimited ranks highest, an invalid key has none.
      sortValue: (licenseKey) =>
        licenseKey.valid ? (limitValue(licenseKey.usageLimits['users']) ?? Number.MAX_SAFE_INTEGER) : undefined,
      cell: (licenseKey) =>
        licenseKey.valid
          ? limitsOf(licenseKey.usageLimits).map((limit) => (
              <div key={limit.name} className="whitespace-nowrap">
                {limit.text}
              </div>
            ))
          : '—',
    },
    {
      id: 'status',
      header: t('columns.status'),
      sortable: true,
      sortValue: (licenseKey) => t(licenseKey.valid ? 'status.valid' : 'status.invalid'),
      cell: (licenseKey) => (
        <div className="flex flex-col items-start gap-1">
          <Chip color={licenseKey.valid ? 'success' : 'danger'}>
            {t(licenseKey.valid ? 'status.valid' : 'status.invalid')}
          </Chip>
          {!licenseKey.valid && <span>{licenseReasonText(t, tExists, licenseKey.reason)}</span>}
          {licenseKey.expiresAt && (
            <span className="text-xs text-muted">
              {t(new Date(licenseKey.expiresAt) < new Date() ? 'status.expired' : 'status.expires', {
                date: new Date(licenseKey.expiresAt).toLocaleDateString(),
              })}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (licenseKey) => (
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
                message: t(licenseKeys?.length === 1 ? 'remove.messageLast' : 'remove.message'),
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
      urlPrefix="licenses"
      isLoading={isLoading}
      loadingLabel={t('loading')}
      error={error}
      emptyMessage={t('empty')}
    />
  );
}
