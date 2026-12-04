import {
  AttraccessUser,
  Button,
  DataTable,
  DataTableColumn,
  DataTableSortValue,
  TableRowAction,
  TableRowActions,
  UserIdentity,
  UserSearch,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { User } from '@attraccess/react-query-client';
import { ReactNode, useCallback, useState } from 'react';
import { PlusIcon } from 'lucide-react';

import de from './de.json';
import en from './en.json';

const PAGE_SIZE = 10;

/** A row action of the shared TableRowActions menu, called with the row's user. */
export interface Action<TUser> extends Omit<TableRowAction, 'onPress' | 'href'> {
  onPress: (user: TUser) => unknown;
}

export interface Column<TUser> {
  key: string;
  label: string;
  value: ReactNode | ((user: TUser) => ReactNode);
  /** Makes the column sortable by this value. */
  sortValue?: (user: TUser) => DataTableSortValue;
  headerClassName?: string;
  cellClassName?: string;
}

interface Props<TUser> {
  selectedUsers?: TUser[];
  selectedUserIsLoading?: boolean;
  onAddToSelection: (user: UserIdentity) => void;
  addToSelectionIsLoading?: boolean;
  actions?: Action<TUser>[] | ((user: TUser) => Action<TUser>[]);
  additionalColumns?: Column<TUser>[];
  rowClassName?: string | ((user: TUser) => string | undefined);
  /** Keeps the list's sort, search and page in the URL under this prefix; without it they stay local. */
  urlPrefix?: string;
}

export function UserSelectionList<TUser extends User = User>(props: Readonly<Props<TUser>>) {
  const { selectedUsers, onAddToSelection, addToSelectionIsLoading, actions, additionalColumns, rowClassName } = props;

  const { t } = useTranslations({
    de,
    en,
  });

  const [userSearchSelection, setUserSearchSelection] = useState<UserIdentity | null>(null);
  const [pickerResetSignal, setPickerResetSignal] = useState(0);

  const onAddUser = useCallback(() => {
    if (userSearchSelection) {
      onAddToSelection(userSearchSelection);
      // Clear the picker after adding so a repeat click cannot silently re-add
      // the same user; matches the reset behavior of the drawer consumers.
      setUserSearchSelection(null);
      setPickerResetSignal((signal) => signal + 1);
    }
  }, [userSearchSelection, onAddToSelection]);

  const rowActions = (user: TUser): TableRowAction[] => {
    const userActions = typeof actions === 'function' ? actions(user) : (actions ?? []);
    return userActions.map((action) => ({ ...action, onPress: () => action.onPress(user) }));
  };

  const users = (selectedUsers ?? []).filter((user): user is TUser => !!user && typeof user.id === 'number');

  const columns: DataTableColumn<TUser>[] = [
    {
      id: 'user',
      header: t('selectedUsers.columns.user'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (user) => user.username,
      searchValue: (user) => [user.username, user.firstName, user.lastName],
      cellClassName: 'w-full',
      cell: (user) => <AttraccessUser user={user} />,
    },
    ...(additionalColumns ?? []).map((column): DataTableColumn<TUser> => ({
      id: column.key,
      header: column.label,
      sortable: !!column.sortValue,
      sortValue: column.sortValue,
      headerClassName: column.headerClassName,
      cellClassName: column.cellClassName,
      cell: (user) => (typeof column.value === 'function' ? column.value(user) : column.value),
    })),
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (user) => <TableRowActions itemName={user.username} actions={rowActions(user)} />,
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <UserSearch
        wrapperProps={{ className: 'w-full' }}
        size="sm"
        resetSignal={pickerResetSignal}
        onSelectionChange={setUserSearchSelection}
        afterSelection={
          userSearchSelection && (
            <Button variant="primary" onPress={onAddUser} isPending={addToSelectionIsLoading} isIconOnly>
              <PlusIcon className="w-4 h-4" />
            </Button>
          )
        }
      />

      <DataTable
        aria-label={t('table.ariaLabel')}
        columns={columns}
        rows={users}
        search
        pageSize={PAGE_SIZE}
        defaultSort={{ column: 'user', direction: 'ascending' }}
        urlPrefix={props.urlPrefix}
        persistInUrl={props.urlPrefix !== undefined}
        rowProps={(user) => ({ className: typeof rowClassName === 'function' ? rowClassName(user) : rowClassName })}
      />
    </div>
  );
}
