// Columns of the NFC card list: id, enrolment, UID, last use, status and the row actions
// FEATURE: the card list sorts and filters like every other table
import { DataTableColumn, DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { NfcCard } from '@attraccess/react-query-client';
import { NfcCardRowActions } from './NfcCardRowActions';
import { NfcCardStatusChip } from './NfcCardStatusChip';
import { NfcCardTypeChip } from './NfcCardTypeChip';
import de from './de.json';
import en from './en.json';

function compareHexUids(a: string, b: string): number {
  const left = a.toUpperCase();
  const right = b.toUpperCase();
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function useNfcCardColumns(onDeleteClick: (cardId: number) => void): DataTableColumn<NfcCard>[] {
  const { t } = useTranslations({ de, en });
  const header = (key: string) => t(`nfcCardsTable.headers.${key}`);

  return [
    {
      id: 'id',
      header: header('id'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (card) => card.id,
      cell: (card) => card.id,
    },
    {
      id: 'createdAt',
      header: header('createdAt'),
      sortable: true,
      sortValue: (card) => new Date(card.createdAt),
      cell: (card) => <DateTimeDisplay date={card.createdAt} />,
    },
    {
      id: 'uid',
      header: header('uid'),
      sortable: true,
      searchable: true,
      sortValue: (card) => card.uid,
      // A hex UID: compared character by character, not as a number like the natural sort of other text.
      compare: (a, b) => compareHexUids(a.uid, b.uid),
      cell: (card) => card.uid,
    },
    {
      id: 'lastSeen',
      header: header('lastSeen'),
      sortable: true,
      sortValue: (card) => (card.lastSeen ? new Date(card.lastSeen) : null),
      cell: (card) => <DateTimeDisplay date={card.lastSeen} />,
    },
    {
      id: 'status',
      header: header('status'),
      sortable: true,
      sortValue: (card) => card.isActive,
      cell: (card) => (
        <div className="flex flex-wrap items-center gap-1">
          <NfcCardStatusChip isActive={card.isActive} />
          <NfcCardTypeChip card={card} />
        </div>
      ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (card) => <NfcCardRowActions card={card} onDeleteClick={() => onDeleteClick(card.id)} />,
    },
  ];
}
