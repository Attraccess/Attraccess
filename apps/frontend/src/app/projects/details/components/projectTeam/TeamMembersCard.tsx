import { useCallback, useMemo } from 'react';
import { Card, Chip, Skeleton } from '@heroui/react';
import {
  ApiError,
  RemoveProjectMemberMutationResult,
  UseListProjectMembersKeyFn,
  useListProjectMembers,
  useRemoveProjectMember,
} from '@attraccess/react-query-client';
import { AttraccessUser, ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { UserMinus2Icon } from 'lucide-react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import en from './en.json';
import de from './de.json';

type TeamMembersCardProps = {
  projectId: number;
  isOwner: boolean;
};

export function TeamMembersCard(props: Readonly<TeamMembersCardProps>) {
  const { projectId, isOwner } = props;
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const { data, isLoading } = useListProjectMembers({ path: { id: projectId } }, undefined, {
    enabled: isOwner,
  });

  const members = useMemo(() => data?.members ?? [], [data?.members]);

  const invalidateMembers = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: UseListProjectMembersKeyFn({ path: { id: projectId } }),
    });
  }, [projectId, queryClient]);

  const { mutateAsync: removeMember } = useRemoveProjectMember<RemoveProjectMemberMutationResult, ApiError>(undefined, {
    onSuccess: () => {
      toast.success({ title: t('success.remove') });
      invalidateMembers();
    },
    onError: (error) => {
      toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });
    },
  });

  const memberRows = useMemo(() => {
    if (isLoading) {
      return (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      );
    }

    if (!members.length) {
      return <p className="text-small text-default-500">{t('sections.members.empty')}</p>;
    }

    return members.map((member) => (
      <div
        key={member.id}
        className="flex items-center justify-between gap-3 rounded-medium border border-default-200 p-3"
      >
        <AttraccessUser user={member.user} />
        <div className="flex items-center gap-2">
          <Chip variant="soft">{t(`roles.${member.role}` as const)}</Chip>
          <ConfirmableButton
            label={<span className="sr-only">{t('actions.remove')}</span>}
            icon={<UserMinus2Icon className="size-4" />}
            status="error"
            onConfirm={() => removeMember({ path: { id: projectId, memberId: member.id } })}
            confirm={{
              title: t('confirmRemove.title'),
              message: t('confirmRemove.message', { name: formatUserDisplayName(member.user) }),
              confirmLabel: t('actions.remove'),
              'data-cy': 'project-member-remove-dialog',
              confirmDataCy: 'project-member-remove-confirm',
            }}
            buttonProps={{ isIconOnly: true, variant: 'danger-soft' }}
          />
        </div>
      </div>
    ));
  }, [isLoading, members, projectId, removeMember, t]);

  if (!isOwner) {
    return null;
  }

  return (
    <Card>
      <Card.Header>
        <p className="text-large font-semibold">{t('sections.members.title')}</p>
      </Card.Header>
      <Card.Content className="space-y-4">
        <div className="flex items-center justify-between gap-4 rounded-medium border border-default-200 p-3">
          {data?.owner ? <AttraccessUser user={data.owner} /> : <Skeleton className="h-10 w-full" />}
          <Chip color="accent" variant="soft">
            {t('owner')}
          </Chip>
        </div>
        <div className="space-y-3">{memberRows}</div>
      </Card.Content>
    </Card>
  );
}
