// Columns of the projects list; name and creation date sort on the server
// FEATURE: the projects page searches, sorts and pages through every accessible project
import { type DataTableColumn, useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { Project, ProjectSortField } from '@attraccess/react-query-client';
import { formatUserDisplayName } from '@attraccess/shared';
import { Avatar, AvatarFallback, AvatarImage, Chip } from '@heroui/react';
import { FolderIcon } from 'lucide-react';
import { filenameToUrl } from '../../api';
import en from './en.json';
import de from './de.json';

/** Column ids the project list API sorts by (`ProjectSortField`). */
export const PROJECTS_TABLE_SORT_COLUMNS: readonly `${ProjectSortField}`[] = ['name', 'createdAt'];

export function useProjectsListColumns(): DataTableColumn<Project>[] {
  const { t } = useTranslations({ en, de });
  const formatDate = useDateTimeFormatter({ showTime: false });
  return [
    {
      id: 'name',
      header: t('table.columns.name'),
      isRowHeader: true,
      sortable: true,
      cell: (project) => (
        <div className="flex min-w-48 items-center gap-3">
          <Avatar className="size-8 shrink-0 rounded-medium">
            <AvatarImage
              className="object-cover"
              src={filenameToUrl(project.logo) || '/project-no-thumbnail.svg'}
              alt=""
            />
            <AvatarFallback>
              <FolderIcon size={16} />
            </AvatarFallback>
          </Avatar>
          <span className="font-medium">{project.name}</span>
          {project.archivedAt && (
            <Chip variant="soft" color="warning">
              {t('filters.archivedBadge')}
            </Chip>
          )}
        </div>
      ),
    },
    {
      id: 'description',
      header: t('table.columns.description'),
      className: 'hidden lg:table-cell',
      cell: (project) => <span className="line-clamp-2 max-w-md text-muted">{project.description || '—'}</span>,
    },
    {
      id: 'owner',
      header: t('table.columns.owner'),
      className: 'hidden sm:table-cell',
      cellClassName: 'whitespace-nowrap',
      cell: (project) => (project.owner ? formatUserDisplayName(project.owner) : '—'),
    },
    {
      id: 'createdAt',
      header: t('table.columns.createdAt'),
      sortable: true,
      cellClassName: 'whitespace-nowrap',
      cell: (project) => formatDate(project.createdAt),
    },
  ];
}
