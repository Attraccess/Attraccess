import { Card, Skeleton, Chip } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { formatUserDisplayName } from '@attraccess/shared';
import { FolderIcon, PlusIcon } from 'lucide-react';
import { UpsertProjectModal } from './upsertModal/index';
import {
  ApiError,
  FindManyProjectsResponseDto,
  Project,
  ProjectSortField,
  SortDirection,
  AcceptProjectInvitationMutationResult,
  DeclineProjectInvitationMutationResult,
  UseListMyProjectInvitationsKeyFn,
  useAcceptProjectInvitation,
  useDeclineProjectInvitation,
  useListMyProjectInvitations,
  useFindManyProjects,
  useFindManyProjectsKey,
} from '@attraccess/react-query-client';
import {
  Button,
  ConfirmableButton,
  DataTable,
  type DataTableFilter,
  PageHeader,
  toApiSort,
  useDateTimeFormatter,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import { useToastMessage } from '../../components/toastProvider';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useInvitationHighlight } from './useInvitationHighlight';
import { PROJECTS_TABLE_SORT_COLUMNS, useProjectsListColumns } from './useProjectsListColumns';

const PAGE_SIZE = 25;
const ARCHIVED_FILTER = 'archived';

/** The projects the user owns or belongs to, searched, sorted and paged by the server, and their invitations. */
export function ProjectsListPage() {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const navigate = useNavigate();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const filters: DataTableFilter<Project>[] = [
    {
      id: ARCHIVED_FILTER,
      label: t('filters.archived.label'),
      defaultValue: 'hide',
      options: [
        { value: 'hide', label: t('filters.archived.hide') },
        { value: 'show', label: t('filters.archived.show') },
      ],
      expandingValues: ['show'],
      'data-cy': 'projects-archived-filter',
    },
  ];
  const table = useTableUrlState({
    defaultSort: { column: 'name', direction: 'ascending' },
    sortableColumns: PROJECTS_TABLE_SORT_COLUMNS,
    filters,
  });
  const includeArchived = table.filters[ARCHIVED_FILTER] === 'show';
  const columns = useProjectsListColumns();
  const search = table.debouncedQuery.trim();
  const {
    data: projects,
    isLoading,
    isError,
    isPlaceholderData,
  } = useFindManyProjects<FindManyProjectsResponseDto>(
    {
      query: {
        page: table.page,
        limit: PAGE_SIZE,
        includeArchived,
        ...(search ? { search } : {}),
        ...toApiSort<ProjectSortField, SortDirection>(table.sort),
      },
    },
    undefined,
    // Keeps the rows, and the focus in the search field, while another page, search or sort loads.
    { placeholderData: keepPreviousData },
  );
  const { data: invitations, isLoading: isLoadingInvitations } = useListMyProjectInvitations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const [acceptingInvitationId, setAcceptingInvitationId] = useState<number | null>(null);
  const [decliningInvitationId, setDecliningInvitationId] = useState<number | null>(null);

  const hasInvitations = (invitations?.length ?? 0) > 0;
  const { invitationRefs, highlightedInvitationId } = useInvitationHighlight(hasInvitations);

  const invalidateInvitations = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: UseListMyProjectInvitationsKeyFn(),
      }),
      queryClient.invalidateQueries({
        queryKey: [useFindManyProjectsKey],
      }),
    ]);
  }, [queryClient]);

  const { mutateAsync: acceptInvitation } = useAcceptProjectInvitation<AcceptProjectInvitationMutationResult, ApiError>(
    undefined,
    {
      onSuccess: () => {
        toast.success({ title: t('invitations.success.accept') });
        invalidateInvitations();
      },
      onError: (error) => {
        toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });
      },
      onSettled: () => setAcceptingInvitationId(null),
    },
  );

  const { mutateAsync: declineInvitation } = useDeclineProjectInvitation<
    DeclineProjectInvitationMutationResult,
    ApiError
  >(undefined, {
    onSuccess: () => {
      toast.success({ title: t('invitations.success.decline') });
      invalidateInvitations();
    },
    onError: (error) => {
      toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });
    },
    onSettled: () => setDecliningInvitationId(null),
  });

  const handleAccept = useCallback(
    async (invitationId: number) => {
      setAcceptingInvitationId(invitationId);
      await acceptInvitation({ path: { invitationId } });
    },
    [acceptInvitation],
  );

  const handleDecline = useCallback(
    async (invitationId: number) => {
      setDecliningInvitationId(invitationId);
      await declineInvitation({ path: { invitationId } });
    },
    [declineInvitation],
  );

  const invitationContent = useMemo(() => {
    if (isLoadingInvitations && !hasInvitations) {
      return (
        <>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </>
      );
    }

    if (!hasInvitations) {
      return <p className="text-small text-default-500">{t('invitations.empty')}</p>;
    }

    return invitations?.map((invitation) => (
      <div
        key={invitation.id}
        ref={(el) => {
          invitationRefs.current[invitation.id] = el;
        }}
        className={`flex flex-col gap-3 rounded-medium border border-default-200 p-3 transition-all ${
          highlightedInvitationId === invitation.id ? 'border-primary ring-2 ring-primary/60' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{invitation.project?.name ?? '—'}</p>
            <p className="text-small text-default-500">
              {t('invitations.invitedBy', {
                name: invitation.inviter ? formatUserDisplayName(invitation.inviter) : '—',
              })}
            </p>
          </div>
          <Chip variant="soft">{t(`invitations.roles.${invitation.requestedRole}` as const)}</Chip>
        </div>
        <div className="text-tiny text-default-400">{formatDateTime(invitation.createdAt)}</div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="primary"

            isPending={acceptingInvitationId === invitation.id}
            onPress={() => handleAccept(invitation.id)}
          >
            {t('invitations.actions.accept')}
          </Button>
          <ConfirmableButton
            status="warning"
            label={t('invitations.actions.decline')}
            isPending={decliningInvitationId === invitation.id}
            onConfirm={() => handleDecline(invitation.id)}
            buttonProps={{ variant: 'danger-soft' }}
            confirm={{
              title: t('invitations.declineConfirm.title', { project: invitation.project?.name ?? '—' }),
              message: t('invitations.declineConfirm.message', { project: invitation.project?.name ?? '—' }),
              cancelLabel: t('invitations.declineConfirm.keep'),
            }}
          />
        </div>
      </div>
    ));
  }, [
    acceptingInvitationId,
    decliningInvitationId,
    handleAccept,
    handleDecline,
    formatDateTime,
    hasInvitations,
    highlightedInvitationId,
    invitations,
    invitationRefs,
    isLoadingInvitations,
    t,
  ]);

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        icon={<FolderIcon />}
        actions={[
          {
            key: 'create',
            label: t('actions.create'),
            icon: <PlusIcon size={18} />,
            variant: 'primary',
            renderTrigger: (triggerProps) => (
              <UpsertProjectModal>{(onOpen) => <Button {...triggerProps} onPress={onOpen} />}</UpsertProjectModal>
            ),
          },
        ]}
      />

      {(isLoadingInvitations || hasInvitations) && (
        <Card className="mb-6">
          <Card.Header className="flex flex-col items-start gap-1">
            <p className="text-large font-semibold">{t('invitations.title')}</p>
            <p className="text-small text-default-500">{t('invitations.description')}</p>
          </Card.Header>
          <Card.Content className="space-y-3">{invitationContent}</Card.Content>
        </Card>
      )}

      <DataTable<Project>
        aria-label={t('table.label')}
        data-cy="projects-table"
        columns={columns}
        rows={projects?.data ?? []}
        mode="server"
        state={table}
        totalItems={projects?.total ?? 0}
        pageSize={PAGE_SIZE}
        search={{ placeholder: t('table.searchPlaceholder') }}
        filters={filters}
        rowProps={(project) => ({
          className: 'cursor-pointer',
          onAction: () => navigate(`/projects/${project.id}`),
          'data-cy': `projects-table-row-${project.id}`,
        })}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        error={isError ? { title: t('table.loadError') } : null}
        emptyMessage={includeArchived ? t('table.empty') : t('table.emptyActive')}
      />
    </div>
  );
}
