import { useMemo } from 'react';
import { DataTable, DataTableColumn, useTranslations } from '@attraccess/plugins-frontend-ui';
import { PREVIEW_ROW_COUNT } from './useCsvPreview';
import en from './en.json';
import de from './de.json';

interface PreviewUser {
  index: number;
  username: string;
  email: string;
  name: string;
}

interface CsvPreviewTableProps {
  csvHeaders: string[];
  previewRows: string[][];
  usernameKey?: string;
  emailKey?: string;
  firstNameKey?: string;
  lastNameKey?: string;
}

/** The first rows of the CSV as they would be invited with the current column mapping. */
export function CsvPreviewTable({
  csvHeaders,
  previewRows,
  usernameKey,
  emailKey,
  firstNameKey,
  lastNameKey,
}: Readonly<CsvPreviewTableProps>) {
  const { t } = useTranslations({ en, de });

  const previewUsers = useMemo((): PreviewUser[] => {
    if (!csvHeaders.length && !previewRows.length) return [];

    return previewRows.slice(0, PREVIEW_ROW_COUNT).map((columns, index) => {
      const data: Record<string, string> = {};

      csvHeaders.forEach((header, headerIndex) => {
        const column = columns[headerIndex] ?? '';
        data[header] = column;
      });

      return {
        index: index + 1,
        username: data[usernameKey ?? ''] ?? '',
        email: data[emailKey ?? ''] ?? '',
        name: [data[firstNameKey ?? ''], data[lastNameKey ?? '']]
          .map((part) => part?.trim() ?? '')
          .filter(Boolean)
          .join(' '),
      };
    });
  }, [csvHeaders, previewRows, usernameKey, emailKey, firstNameKey, lastNameKey]);

  const columns: DataTableColumn<PreviewUser>[] = [
    { id: 'index', header: t('preview.columns.index'), isRowHeader: true, cell: (user) => `#${user.index}` },
    { id: 'username', header: t('preview.columns.username'), cellClassName: 'w-full', cell: (user) => user.username },
    { id: 'name', header: t('preview.columns.name'), cell: (user) => user.name },
    { id: 'email', header: t('preview.columns.email'), cell: (user) => user.email },
  ];

  // Kept in file row order: the preview shows the first rows of the CSV.
  return (
    <DataTable<PreviewUser>
      aria-label="csv-invite-table"
      data-cy="csv-invite-table"
      columns={columns}
      rows={previewUsers}
      getRowId={(user) => user.index}
    />
  );
}
