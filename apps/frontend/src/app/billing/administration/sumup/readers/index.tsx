import {
  DataTable,
  DataTableColumn,
  PageHeader,
  TableRowActions,
  useTranslations,
  useDataTableQuery,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { Button, Card, CardProps } from '@heroui/react';
import { SmartphoneNfcIcon, Trash2Icon } from 'lucide-react';
import {
  SumUpReaderDto,
  useGetSumUpConfiguration,
  useGetSumUpReaders,
  useGetSumUpReadersKey,
  useRemoveSumUpReader,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import { SumUpReadersPairing } from './pairing';

export function SumUpReadersCard(props: Omit<CardProps, 'children'>) {
  const { t, tExists, language } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const readersQuery = useGetSumUpReaders({}, undefined, {
    refetchInterval: 5000,
  });
  const { data: readers } = readersQuery;
  const readersState = useDataTableQuery(readersQuery);

  const { data: configuration } = useGetSumUpConfiguration();

  const { mutateAsync: removeReader } = useRemoveSumUpReader(undefined, {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [useGetSumUpReadersKey] }),
    onError: (error: Error) => toast.apiError({ error, t, tExists, baseTranslationKey: 'api' }),
  });

  const columns: DataTableColumn<SumUpReaderDto>[] = [
    {
      id: 'name',
      header: t('table.columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (reader) => reader.name,
      cell: (reader) => reader.name,
    },
    {
      id: 'device',
      header: t('table.columns.device'),
      sortable: true,
      searchable: true,
      sortValue: (reader) => reader.device.model,
      cell: (reader) => reader.device.model,
    },
    {
      id: 'status',
      header: t('table.columns.status'),
      sortable: true,
      sortValue: (reader) => reader.status,
      cell: (reader) => reader.status,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (reader) => (
        <TableRowActions
          itemName={reader.name}
          actions={[
            {
              key: 'delete',
              label: t('table.actions.deleteReader'),
              icon: Trash2Icon,
              tone: 'danger',
              onPress: () => removeReader({ path: { readerId: reader.id } }),
              confirm: {
                title: t('deleteConfirm.title', { name: reader.name }),
                message: t('deleteConfirm.message'),
              },
            },
          ]}
        />
      ),
    },
  ];

  if (!configuration?.enabled) {
    return null;
  }

  return (
    <Card {...props}>
      <Card.Header>
        <PageHeader
          icon={<SmartphoneNfcIcon />}
          title={t('title')}
          subtitle={t('subtitle')}
          noMargin
          actions={[
            {
              key: 'pair-reader',
              label: t('actions.pairReader'),
              icon: <Trash2Icon className="w-4 h-4" />,
              variant: 'primary',
              renderTrigger: (triggerProps) => (
                <SumUpReadersPairing>{(onOpen) => <Button {...triggerProps} onPress={onOpen} />}</SumUpReadersPairing>
              ),
            },
          ]}
        />
      </Card.Header>

      <Card.Content className="flex flex-col gap-4">
        {readersQuery.isError && readers && <StatusAlert status="warning" role="status" title={t('refreshError')} />}
        <DataTable
          {...readersState}
          aria-label={t('table.ariaLabel')}
          columns={columns}
          rows={readers}
          search
          urlPrefix="readers"
          // Re-renders the rows when the language changes.
          dependencies={[language]}
        />
      </Card.Content>
    </Card>
  );
}
