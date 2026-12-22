import {
  DataTable,
  DataTableColumn,
  DateTimeDisplay,
  StandardModal,
  useTranslations,
  type DataTableErrorState,
} from '@attraccess/plugins-frontend-ui';
import { Button, ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { IntroductionStatusChip } from '../../IntroductionStatusChip';
import { ResourceIntroductionHistoryItem } from '@attraccess/react-query-client';

import en from './en.json';
import de from './de.json';

const ROWS_PER_PAGE = 10;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  isLoading: boolean;
  error: DataTableErrorState | null;
  history: ResourceIntroductionHistoryItem[];
}
export function IntroductionHistoryModal(props: Readonly<Props>) {
  const { isOpen, history, isLoading, error, onClose } = props;

  const { t } = useTranslations({ en, de });

  const columns: DataTableColumn<ResourceIntroductionHistoryItem>[] = [
    {
      id: 'date',
      header: t('table.columns.date'),
      isRowHeader: true,
      sortable: true,
      sortValue: (item) => new Date(item.createdAt),
      cell: (item) => <DateTimeDisplay date={item.createdAt} />,
    },
    {
      id: 'action',
      header: t('table.columns.action'),
      sortable: true,
      sortValue: (item) => item.action,
      cell: (item) => <IntroductionStatusChip isValid={item.action === 'grant'} />,
    },
    {
      id: 'comment',
      header: t('table.columns.comment'),
      cell: (item) => <blockquote className="text-sm whitespace-pre-wrap">{item.comment}</blockquote>,
    },
  ];

  return (
    <StandardModal
      isOpen={isOpen}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      size="lg"
    >
      {({ close }) => (
        <>
          <ModalHeader>
            <ModalHeading>{t('modal.title')}</ModalHeading>
          </ModalHeader>
          <ModalBody>
            <DataTable
              aria-label={t('table.ariaLabel')}
              columns={columns}
              rows={history}
              isLoading={isLoading}
              error={error}
              pageSize={ROWS_PER_PAGE}
              defaultSort={{ column: 'date', direction: 'descending' }}
              persistInUrl={false}
            />
          </ModalBody>
          <ModalFooter>
            <Button onPress={close}>{t('modal.closeButton')}</Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
}
