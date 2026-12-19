import { useCallback, useMemo, useState } from 'react';
import { formatUserDisplayName } from '@attraccess/shared';
import { Card, Chip, Skeleton } from '@heroui/react';
import {
  ApiError,
  ProjectInvitation,
  CancelProjectInvitationMutationResult,
  ResendProjectInvitationMutationResult,
  UseListProjectInvitationsKeyFn,
  useCancelProjectInvitation,
  useListProjectInvitations,
  useResendProjectInvitation,
} from '@attraccess/react-query-client';
import {
  AttraccessUser,
  Button,
  ConfirmableButton,
  useDateTimeFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { RefreshCcwIcon, XIcon } from 'lucide-react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useQueryClient } from '@tanstack/react-query';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import en from './en.json';
import de from './de.json';

type TeamPendingInvitesCardProps = {
  projectId: number;
  isOwner: boolean;
};

export function TeamPendingInvitesCard(props: Readonly<TeamPendingInvitesCardProps>) {
  const { projectId, isOwner } = props;
  const [resendingId, setResendingId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const toast = useToastMessage();
  const queryClient = useQueryClient();

  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const { data: invitations, isLoading } = useListProjectInvitations({ path: { id: projectId } }, undefined, {
    enabled: isOwner,
  });

  const pendingInvitations = useMemo(
    () => (invitations ?? []).filter((invitation) => invitation.status === 'pending'),
    [invitations],
  );

  const invalidateInvitations = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: UseListProjectInvitationsKeyFn({ path: { id: projectId } }),
    });
  }, [projectId, queryClient]);

  const { mutateAsync: resendInvitation } = useResendProjectInvitation<ResendProjectInvitationMutationResult, ApiError>(
    undefined,
    {
      onSuccess: () => {
        toast.success({ title: t('success.resend') });
        invalidateInvitations();
      },
      onError: (error) => {
        toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });
      },
      onSettled: () => setResendingId(null),
    },
  );

  const { mutateAsync: cancelInvitation } = useCancelProjectInvitation<CancelProjectInvitationMutationResult, ApiError>(
    undefined,
    {
      onSuccess: () => {
        toast.success({ title: t('success.cancel') });
        invalidateInvitations();
      },
      onError: (error) => {
        toast.apiError({ error, t, tExists, baseTranslationKey: 'api' });
      },
      onSettled: () => setCancellingId(null),
    },
  );

  if (!isOwner) {
    return null;
  }

  const content = (() => {
    if (isLoading) {
      return (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      );
    }

    if (!pendingInvitations.length) {
      return <p className="text-small text-default-500">{t('sections.pending.empty')}</p>;
    }

    return pendingInvitations.map((invitation) => (
      <PendingInvitationRow
        key={invitation.id}
        invitation={invitation}
        isLoadingResend={resendingId === invitation.id}
        isLoadingCancel={cancellingId === invitation.id}
        onResend={async () => {
          setResendingId(invitation.id);
          await resendInvitation({ path: { id: projectId, invitationId: invitation.id } });
        }}
        onCancel={async () => {
          setCancellingId(invitation.id);
          await cancelInvitation({ path: { id: projectId, invitationId: invitation.id } });
        }}
      />
    ));
  })();

  return (
    <Card>
      <Card.Header className="flex items-center justify-between gap-4">
        <p className="text-large font-semibold">{t('sections.pending.title')}</p>
        <Chip variant="soft">{pendingInvitations.length}</Chip>
      </Card.Header>
      <Card.Content>
        <div className="space-y-3">{content}</div>
      </Card.Content>
    </Card>
  );
}

type PendingInvitationRowProps = {
  invitation: ProjectInvitation;
  isLoadingResend: boolean;
  isLoadingCancel: boolean;
  onResend: () => Promise<void>;
  onCancel: () => Promise<void>;
};

const statusColor: Record<ProjectInvitation['status'], 'default' | 'success' | 'warning' | 'danger'> = {
  pending: 'warning',
  accepted: 'success',
  declined: 'danger',
  canceled: 'default',
};

function PendingInvitationRow(props: Readonly<PendingInvitationRowProps>) {
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const { invitation, isLoadingResend, isLoadingCancel, onCancel, onResend } = props;
  const { t } = useTranslations({ en, de });

  return (
    <div className="flex flex-col gap-2 rounded-medium border border-default-200 p-3">
      <div className="flex items-center justify-between gap-3">
        <AttraccessUser user={invitation.invitedUser} />
        <Chip color={statusColor[invitation.status]} variant="soft">
          {t(`statuses.${invitation.status}` as const)}
        </Chip>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-small text-default-500">
        <span>
          {t(`roles.${invitation.requestedRole}` as const)} · {formatDateTime(invitation.createdAt)}
        </span>
        {invitation.inviter && <span>{formatUserDisplayName(invitation.inviter)}</span>}
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button
          variant="ghost"

          isPending={isLoadingResend}
          onPress={onResend}
        >
          <RefreshCcwIcon className="size-4" />
          {t('actions.resend')}
        </Button>
        <ConfirmableButton
          status="error"
          label={t('actions.cancelInvitation')}
          icon={<XIcon className="size-4" />}
          isPending={isLoadingCancel}
          onConfirm={onCancel}
          buttonProps={{ variant: 'danger-soft' }}
          confirm={{
            title: t('cancelInvitationConfirm.title'),
            message: t('cancelInvitationConfirm.message', { name: formatUserDisplayName(invitation.invitedUser) }),
            cancelLabel: t('cancelInvitationConfirm.keep'),
          }}
        />
      </div>
    </div>
  );
}
