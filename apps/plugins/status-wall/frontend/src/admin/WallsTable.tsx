import { DataTable, type DataTableColumn, type DataTableRowProps } from '@attraccess/plugins-frontend-ui';
import type { Wall } from '../api';
import { useStatusWallTranslations } from '../i18n';
import { WallRowActions } from './WallRowActions';

interface Props {
  walls: Wall[];
  busyId: number | null;
  onShowLink: (wall: Wall) => void;
  onEdit: (wall: Wall) => void;
  onRegenerate: (wall: Wall) => Promise<unknown>;
  onDelete: (wall: Wall) => Promise<unknown>;
}

export function WallsTable({ walls, busyId, onShowLink, onEdit, onRegenerate, onDelete }: Readonly<Props>) {
  const { t, language } = useStatusWallTranslations();

  const describe = ({ selection }: Wall) => {
    if (selection.all) return t('selection.all');
    const parts: string[] = [];
    if (selection.groupIds.length) parts.push(t('selection.groups', { count: selection.groupIds.length }));
    if (selection.resourceIds.length) parts.push(t('selection.resources', { count: selection.resourceIds.length }));
    return parts.join(', ');
  };

  const columns: DataTableColumn<Wall>[] = [
    {
      id: 'name',
      header: t('table.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (wall) => wall.name,
      cellClassName: 'sw:font-medium',
      cell: (wall) => wall.name,
    },
    {
      id: 'shows',
      header: t('table.shows'),
      sortable: true,
      searchable: true,
      sortValue: describe,
      cellClassName: 'sw:text-muted',
      cell: describe,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (wall) => (
        <WallRowActions
          wall={wall}
          isBusy={busyId === wall.id}
          onShowLink={() => onShowLink(wall)}
          onEdit={() => onEdit(wall)}
          onRegenerate={() => onRegenerate(wall)}
          onDelete={() => onDelete(wall)}
        />
      ),
    },
  ];

  return (
    <DataTable<Wall>
      aria-label={t('page.title')}
      data-cy="status-wall-table"
      columns={columns}
      rows={walls}
      rowProps={(wall): DataTableRowProps => ({
        'data-cy': `status-wall-row-${wall.id}`,
        onAction: () => onEdit(wall),
      })}
      urlPrefix="walls"
      defaultSort={{ column: 'name', direction: 'ascending' }}
      search
      emptyMessage={t('page.empty')}
      dependencies={[busyId, language]}
    />
  );
}
