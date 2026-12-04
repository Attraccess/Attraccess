import {
  Chip,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { TableActionsColumnHeader, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { LicenseKeyDto } from '@attraccess/react-query-client';
import { licenseReasonText } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

const KNOWN_LIMITS = ['users', 'resources'];

interface LicenseKeyTableProps {
  licenseKeys: LicenseKeyDto[];
  /** Runs after the user confirmed; rejects to keep the confirmation open. */
  onRemove: (id: string) => Promise<unknown>;
}

export function LicenseKeyTable({ licenseKeys, onRemove }: Readonly<LicenseKeyTableProps>) {
  const { t, tExists } = useTranslations({ en, de });

  /** A missing limit, 0 and -1 mean unlimited; so does the API's null for an infinite one. */
  const limitsOf = (usageLimits: Record<string, unknown>) =>
    [...new Set([...KNOWN_LIMITS, ...Object.keys(usageLimits)])].map((name) => {
      const limit = usageLimits[name];
      const label = tExists(`limits.${name}`) ? t(`limits.${name}`) : name;
      return {
        name,
        text: `${label}: ${typeof limit === 'number' && limit > 0 ? limit : t('limits.unlimited')}`,
      };
    });

  return (
    <Table>
      <TableScrollContainer>
        <TableContent aria-label={t('tableLabel')}>
          <TableHeader>
            <TableColumn isRowHeader>{t('columns.key')}</TableColumn>
            <TableColumn>{t('columns.modules')}</TableColumn>
            <TableColumn>{t('columns.limits')}</TableColumn>
            <TableColumn>{t('columns.status')}</TableColumn>
            <TableColumn>
              <TableActionsColumnHeader />
            </TableColumn>
          </TableHeader>
          <TableBody>
            {licenseKeys.map((licenseKey) => {
              const name = `${t(`kind.${licenseKey.kind}`)} ${licenseKey.id}`;
              return (
                <TableRow key={licenseKey.id} id={licenseKey.id}>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{t(`kind.${licenseKey.kind}`)}</span>
                      <span className="font-mono text-xs text-muted">{licenseKey.id}</span>
                    </div>
                  </TableCell>
                  <TableCell>{licenseKey.modules.join(', ') || '—'}</TableCell>
                  <TableCell>
                    {licenseKey.valid
                      ? limitsOf(licenseKey.usageLimits).map((limit) => (
                          <div key={limit.name} className="whitespace-nowrap">
                            {limit.text}
                          </div>
                        ))
                      : '—'}
                  </TableCell>
                  <TableCell>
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
                  </TableCell>
                  <TableCell>
                    <TableRowActions
                      itemName={name}
                      actions={[
                        {
                          key: 'remove',
                          label: t('remove.action'),
                          icon: Trash2,
                          tone: 'danger',
                          onPress: () => onRemove(licenseKey.id),
                          confirm: {
                            title: t('remove.title'),
                            message: t(licenseKeys.length === 1 ? 'remove.messageLast' : 'remove.message'),
                            confirmDataCy: 'license-key-remove-confirm',
                          },
                          'data-cy': `license-key-remove-${licenseKey.id}`,
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </TableContent>
      </TableScrollContainer>
    </Table>
  );
}
