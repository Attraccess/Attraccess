import { Button } from '@heroui/react';
import { maintenanceUserName } from './maintenanceUserName';
import { useTranslations, DateTimeDisplay, ConfirmableButton } from '@attraccess/plugins-frontend-ui';
import { CheckCircleIcon, XCircleIcon, MessageSquareWarningIcon } from 'lucide-react';
import { useCallback } from 'react';
import {
  ApiError,
  MaintenanceRequestStatus,
  useListMaintenanceRequests,
  useListMaintenanceRequestsKey,
  useResolveMaintenanceRequest,
  useFindMaintenancesKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import {
  MaintenanceReasonDisplay,
  useFormattedMaintenanceReason,
} from '../../../../components/MaintenanceReasonDisplay';
import { useToastMessage } from '../../../../components/toastProvider';
import { SectionCard } from './section-card';
import de from './de.json';
import en from './en.json';

interface Props {
  resourceId: number;
}

/** Somebody else converted or dismissed (400) or deleted (404) the request since the list was loaded. */
function isAlreadyHandled(error: unknown) {
  return error instanceof ApiError && (error.status === 400 || error.status === 404);
}

export function RequestsSection(props: Props) {
  const { resourceId } = props;
  const { t } = useTranslations({ de, en });
  const formatReason = useFormattedMaintenanceReason();
  const queryClient = useQueryClient();
  const toast = useToastMessage();

  const { data: requests } = useListMaintenanceRequests(
    { path: { resourceId }, query: { status: MaintenanceRequestStatus.OPEN } },
    undefined,
    { refetchInterval: 10_000 },
  );

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: [useListMaintenanceRequestsKey] });
    queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });
  }, [queryClient]);

  const {
    mutate: resolveRequest,
    mutateAsync: resolveRequestAsync,
    isPending,
  } = useResolveMaintenanceRequest(undefined, {
    onSuccess: refresh,
    onError: (error) => {
      if (toast.licenseRefusal(error)) return;
      if (isAlreadyHandled(error)) {
        refresh();
        toast.info({
          title: t('activity.requests.alreadyHandled.title'),
          description: t('activity.requests.alreadyHandled.description'),
        });
        return;
      }
      toast.error({
        title: t('activity.requests.error.title'),
        description: t(
          error instanceof ApiError ? 'activity.requests.error.failed' : 'activity.requests.error.offline',
        ),
      });
    },
  });

  // The hook's onError shows the toast for every failure. Of the failures, only "already handled" resolves, so
  // the dialog closes with its row; any other failure rejects and keeps the dialog open for a retry.
  const dismiss = async (requestId: number) => {
    try {
      await resolveRequestAsync({ path: { resourceId, requestId }, body: { action: 'dismiss' } });
    } catch (error) {
      if (!isAlreadyHandled(error)) throw error;
    }
  };

  const open = requests?.data ?? [];
  if (open.length === 0) return null;

  return (
    <SectionCard
      icon={<MessageSquareWarningIcon className="w-4 h-4 shrink-0 text-warning" />}
      title={t('activity.requests.label')}
      count={open.length}
      accent="warning"
    >
      <div className="@container flex flex-col gap-3">
        {open.map((request) => (
          <div
            key={request.id}
            className="rounded-lg border border-warning/40 bg-warning/5 p-4 flex flex-col @sm:flex-row @sm:items-start @sm:justify-between gap-4"
          >
            <div className="flex-1">
              <div className="font-medium mb-1">
                <MaintenanceReasonDisplay reason={request.reason} />
              </div>
              <div className="text-xs text-default-600">
                <span>
                  {t('activity.requests.reportedBy', {
                    name: maintenanceUserName(request.createdByUser) ?? t('activity.requests.someone'),
                  })}
                </span>{' '}
                · <DateTimeDisplay date={request.createdAt} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 @sm:shrink-0">
              <Button
                variant="primary"
                isDisabled={isPending}
                onPress={() =>
                  resolveRequest({ path: { resourceId, requestId: request.id }, body: { action: 'convert' } })
                }
              >
                <CheckCircleIcon className="w-4 h-4" />
                {t('activity.requests.convert')}
              </Button>
              <ConfirmableButton
                label={t('activity.requests.dismiss')}
                icon={<XCircleIcon className="w-4 h-4" />}
                status="warning"
                isDisabled={isPending}
                onConfirm={() => dismiss(request.id)}
                confirm={{
                  title: t('activity.requests.confirmDismiss.title'),
                  message: t('activity.requests.confirmDismiss.message', {
                    reason: formatReason(request.reason),
                    name: maintenanceUserName(request.createdByUser) ?? t('activity.requests.someone'),
                  }),
                  'data-cy': 'maintenance-request-dismiss-dialog',
                  confirmDataCy: 'maintenance-request-dismiss-confirm',
                }}
                buttonProps={{ variant: 'ghost' }}
              />
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
