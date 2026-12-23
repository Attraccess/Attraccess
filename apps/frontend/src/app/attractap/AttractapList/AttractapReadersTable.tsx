// One of the readers page's paired-reader tables: the active readers or those that stopped connecting
// FEATURE: reader tables sort and filter like every other table
import { Card } from '@heroui/react';
import {
  DataTable,
  EmptyState,
  PageHeader,
  useTranslations,
  type DataTableQueryState,
} from '@attraccess/plugins-frontend-ui';
import type { Attractap, AttractapConversionState, AttractapFirmware } from '@attraccess/react-query-client';
import { useAttractapReaderColumns } from './useAttractapReaderColumns';
import de from './de.json';
import en from './en.json';

interface AttractapReadersTableProps extends DataTableQueryState {
  kind: 'active' | 'stale';
  readers: Attractap[];
  firmwares: AttractapFirmware[] | undefined;
  conversion: { readerId: number; state: AttractapConversionState } | null;
  /** No paired reader at all: the empty active table says where readers come from. */
  showEmptyHint: boolean;
  onEdit: (readerId: number) => void;
  onDelete: (readerId: number) => Promise<unknown>;
}

export function AttractapReadersTable(props: Readonly<AttractapReadersTableProps>) {
  const { kind, readers, isLoading, error, firmwares, conversion, showEmptyHint, onEdit, onDelete } = props;
  const { t } = useTranslations({ de, en });
  const columns = useAttractapReaderColumns({ firmwares, conversion, onEdit, onDelete });

  return (
    <Card>
      <Card.Header>
        <PageHeader noMargin title={t(`table.${kind}.title`)} subtitle={t(`table.${kind}.description`)} />
      </Card.Header>
      <Card.Content>
        <DataTable
          aria-label={`${kind} attractaps`}
          columns={columns}
          rows={readers}
          isLoading={isLoading}
          error={error}
          search
          urlPrefix={kind}
          defaultSort={
            kind === 'active'
              ? { column: 'name', direction: 'ascending' }
              : { column: 'lastConnection', direction: 'descending' }
          }
          rowProps={(reader) => ({
            className: kind === 'stale' ? 'border-l-8 border-l-warning' : '',
            onAction: () => onEdit(reader.id),
          })}
          emptyContent={
            <>
              <EmptyState message={t('table.noData')} />
              {showEmptyHint && (
                <p className="pb-6 text-center text-sm text-default-500" data-cy="attractap-list-empty-hint">
                  {t('table.emptyHint')}
                </p>
              )}
            </>
          }
          data-cy={`attractap-list-table-${kind}`}
        />
      </Card.Content>
    </Card>
  );
}
