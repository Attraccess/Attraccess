import { Badge } from '@heroui/react';
import { DataTable, DataTableColumn, useTranslations } from '@attraccess/plugins-frontend-ui';
import { type CsvRowError, getCsvRowErrorFieldKey, getCsvRowErrorReasonKey } from './csvRowErrors';
import en from './en.json';
import de from './de.json';

/** The rows the server rejected, with translated fields and reasons where the API sends a known code. */
export function CsvRowErrorsTable({ rowErrors }: Readonly<{ rowErrors: CsvRowError[] }>) {
  const { t } = useTranslations({ en, de });

  const translateErrorField = (error: CsvRowError) => {
    if (!error.field) return '-';
    const fieldKey = getCsvRowErrorFieldKey(error);
    return fieldKey ? t(fieldKey) : error.field;
  };

  const translateErrorReason = (error: CsvRowError) => {
    const reasonKey = getCsvRowErrorReasonKey(error);
    return reasonKey ? t(reasonKey) : error.message;
  };

  const columns: DataTableColumn<CsvRowError>[] = [
    {
      id: 'row',
      header: t('errors.columns.row'),
      isRowHeader: true,
      cell: (error) => (error.row === 0 ? t('errors.wholeFile') : `#${error.row}`),
    },
    { id: 'field', header: t('errors.columns.field'), cell: translateErrorField },
    { id: 'message', header: t('errors.columns.message'), cell: translateErrorReason },
    { id: 'value', header: t('errors.columns.value'), cell: (error) => error.value ?? '-' },
  ];

  return (
    <div className="flex flex-col gap-2 border border-default-200 rounded-medium p-3">
      <Badge.Anchor>
        <h3 className="text-sm font-semibold">{t('errors.title')}</h3>
        <Badge color="danger" variant="soft">
          {rowErrors.length}
        </Badge>
      </Badge.Anchor>

      {/* Kept in file row order. */}
      <DataTable<CsvRowError>
        aria-label="csv-invite-errors"
        columns={columns}
        rows={rowErrors}
        getRowId={(error) => `${error.row}-${error.field ?? 'general'}`}
      />
    </div>
  );
}
