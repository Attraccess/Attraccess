// The kept projects of one printer, and starting a new one from a model file.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DataTable,
  StatusDialog,
  TableActionsColumnHeader,
  TableRowActions,
  useDateTimeFormatter,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { Trash2Icon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { ModelButton } from './ModelButton';
import { createProject, deleteProject, fetchProjects, slicerPath, type ProjectSummary } from './slicerApi';

export function ProjectList({ printerId }: { printerId: number }) {
  const { t, language } = usePrinterTranslations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const projects = useQuery({ queryKey: ['printers', 'projects', printerId], queryFn: () => fetchProjects(printerId) });
  const formatDate = useDateTimeFormatter({ showTime: false });
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const columns: DataTableColumn<ProjectSummary>[] = [
    {
      id: 'name',
      header: t('slicer.projects.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (project) => project.name,
      cell: (project) => <span className="pr:block pr:sm:min-w-40 pr:wrap-anywhere">{project.name}</span>,
    },
    // The API names the owner to managers only, who see everybody's projects.
    ...(projects.data?.some((project) => project.owner)
      ? [
          {
            id: 'owner',
            header: t('slicer.projects.owner'),
            sortable: true,
            searchable: true,
            sortValue: (project: ProjectSummary) => project.owner,
            cell: (project: ProjectSummary) => project.owner ?? '–',
          },
        ]
      : []),
    {
      id: 'used',
      header: t('slicer.projects.used'),
      sortable: true,
      sortValue: (project) => project.lastUsedAt,
      cell: (project) => formatDate(project.lastUsedAt),
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (project) => (
        <TableRowActions
          itemName={project.name}
          actions={[
            {
              key: 'delete',
              label: t('files.delete'),
              icon: Trash2Icon,
              tone: 'danger',
              confirm: {
                title: t('slicer.projects.deleteTitle'),
                message: t('slicer.projects.deleteText', { name: project.name }),
              },
              onPress: async () => {
                await deleteProject(printerId, project.id).catch((failure: unknown) =>
                  setDeleteError(errorText(failure, language)),
                );
                await client.invalidateQueries({ queryKey: ['printers', 'projects', printerId] });
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="pr:flex pr:flex-col pr:gap-3">
      {projects.data && <RefreshNotice error={projects.error} />}
      <DataTable
        aria-label={t('slicer.projects.title')}
        columns={columns}
        rows={projects.data}
        isLoading={projects.isLoading}
        search
        pageSize={10}
        urlPrefix="projects"
        defaultSort={{ column: 'used', direction: 'descending' }}
        getRowHref={(project) => slicerPath(printerId, project.id)}
        error={
          projects.isError && !projects.data
            ? { title: errorText(projects.error, language), onRetry: () => void projects.refetch() }
            : null
        }
        emptyMessage={t('slicer.projects.empty')}
        toolbar={
          <ModelButton
            label={t('slicer.projects.new')}
            variant="primary"
            onFile={async (file) => {
              const project = await createProject(printerId, file);
              navigate(slicerPath(printerId, project.id));
            }}
          />
        }
      />
      <StatusDialog
        isOpen={deleteError !== null}
        onClose={() => setDeleteError(null)}
        status="error"
        title={t('slicer.projects.deleteFailed')}
      >
        {deleteError}
      </StatusDialog>
    </div>
  );
}
