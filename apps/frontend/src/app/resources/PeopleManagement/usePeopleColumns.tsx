// Columns of the people table: person, role, introduction and the row actions
// FEATURE: the people table sorts and filters like every other table
import { Link } from '@heroui/react';
import { AwardIcon, CheckIcon, WrenchIcon } from 'lucide-react';
import { formatUserDisplayName } from '@attraccess/shared';
import { AttraccessUser, DataTableColumn, DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { PeopleRowActions, PeopleRowActionsProps } from './PeopleRowActions';
import { PersonRow } from './types';
import en from './en.json';
import de from './de.json';

type PeopleColumnsOptions = Omit<PeopleRowActionsProps, 'row'>;

/** Introducer before maintainer before neither, for sorting by role. */
function roleRank(row: PersonRow) {
  return (row.isIntroducer ? 2 : 0) + (row.isMaintainer ? 1 : 0);
}

export function usePeopleColumns(options: PeopleColumnsOptions): DataTableColumn<PersonRow>[] {
  const { target } = options;
  const { t } = useTranslations({ en, de });

  return [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => formatUserDisplayName(row.user),
      searchValue: (row) => [row.user.username, row.user.firstName, row.user.lastName],
      cell: (row) => <AttraccessUser user={row.user} />,
    },
    {
      id: 'role',
      header: t('columns.role'),
      sortable: true,
      sortValue: (row) => roleRank(row) || null,
      cell: (row) => (
        <div className="flex flex-col gap-1">
          {row.isIntroducer && (
            <span className="inline-flex items-center gap-1 text-success">
              <AwardIcon className="w-4 h-4" />
              {t('roles.introducer')}
            </span>
          )}
          {row.isMaintainer && (
            <span className="inline-flex items-center gap-1 text-primary">
              <WrenchIcon className="w-4 h-4" />
              {t('roles.maintainer')}
            </span>
          )}
          {!row.isIntroducer && !row.isMaintainer && <span className="text-foreground-400">{t('value.no')}</span>}
        </div>
      ),
    },
    {
      id: 'introduced',
      header: t('columns.introduced'),
      sortable: true,
      sortValue: (row) => (row.introductionLastEventAt ? new Date(row.introductionLastEventAt) : null),
      cellClassName: 'min-w-64',
      cell: (row) => (
        <div className="flex flex-col gap-1">
          {row.introduction && row.introductionLastEventAt && (
            <span className={row.hasValidDirectIntroduction ? 'text-success' : 'text-danger'}>
              {target.type === 'resource' && <span className="block text-sm">{t('sources.direct')}</span>}
              <span className="inline-flex items-center gap-1">
                {row.hasValidDirectIntroduction && <CheckIcon className="w-4 h-4" />}
                <DateTimeDisplay date={row.introductionLastEventAt} />
              </span>
            </span>
          )}
          {row.inheritedIntroductions.map((introduction) => (
            <Link key={introduction.id} href={`/resource-groups/${introduction.resourceGroupId}`}>
              {t('sources.group', { group: introduction.resourceGroup.name })}
            </Link>
          ))}
          {!row.introduction && !row.inheritedIntroductions.length && (
            <span className="text-foreground-400">{t('value.no')}</span>
          )}
        </div>
      ),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (row) => <PeopleRowActions {...options} row={row} />,
    },
  ];
}
