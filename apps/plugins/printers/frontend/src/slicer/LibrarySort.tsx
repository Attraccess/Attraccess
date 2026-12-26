// The order of the file list where the table offers no column to click: the cards of a phone, and the columns a narrow
// window leaves out. Used by LibraryList.
import type { DataTableColumn, DataTableSort, DataTableState } from '@attraccess/plugins-frontend-ui';
import type { LibraryEntry } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChoiceSelect } from '../shared/ChoiceSelect';

export function LibrarySort({
  columns,
  sort,
  onSort,
}: {
  columns: DataTableColumn<LibraryEntry>[];
  sort: DataTableState['sort'];
  onSort: (sort: DataTableSort) => void;
}) {
  const { t } = usePrinterTranslations();
  const options = columns
    .filter((column) => column.sortable)
    .flatMap((column) =>
      (column.id === 'used' ? (['descending', 'ascending'] as const) : (['ascending', 'descending'] as const)).map(
        (direction) => ({
          value: `${column.id}:${direction}`,
          label: `${column.header}, ${t(`slicer.files.sortDirection.${column.id === 'used' ? 'date' : 'text'}.${direction}`)}`,
        }),
      ),
    );
  return (
    <div className="pr:w-full pr:sm:w-64 pr:lg:hidden" data-cy="printers-slicer-sort">
      <ChoiceSelect
        label={t('slicer.files.sort')}
        variant="secondary"
        value={sort ? `${sort.column}:${sort.direction}` : ''}
        options={options}
        onChange={(value) => {
          const [column, direction] = value.split(':');
          onSort({ column, direction: direction as DataTableSort['direction'] });
        }}
      />
    </div>
  );
}
