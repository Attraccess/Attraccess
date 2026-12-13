import { Spinner } from '@heroui/react';
import { Button, ConfirmableButton, StatusAlert, useFormatDateTime } from '@attraccess/plugins-frontend-ui';
import type { ApiError, StoppedFlowDto } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../../../components/toastProvider';
import type { FlowOwner } from '../flowOwner';
import type { CheckedDocument } from './flowDocument';
import { useDiscardFlowRepair, useFlowRepairQuery } from './flowRepairApi';
import { FlowRepairScreen } from './FlowRepairScreen';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  stopped: StoppedFlowDto;
  onShowOnCanvas: (checked: CheckedDocument) => void;
  onHasPastedText: (hasText: boolean) => void;
  onDiscarded: () => void;
}

/** The repair screen of a flow that an update stopped. */
export function StoppedFlowRepair(props: Readonly<Props>) {
  const { owner, stopped, onShowOnCanvas, onHasPastedText, onDiscarded } = props;
  const { t, tExists } = useFlowRepairTranslations();
  const toast = useToastMessage();
  const date = useFormatDateTime(stopped.stoppedAt);
  const { data: repair, isError, isFetching, refetch } = useFlowRepairQuery(owner, true);
  const discard = useDiscardFlowRepair(owner);

  const onDiscard = async () => {
    try {
      await discard();
      onDiscarded();
      toast.success({ title: t('discard.done') });
    } catch (error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
      throw error;
    }
  };

  const discardButton = (
    <ConfirmableButton
      label={t('discard.label')}
      status="error"
      buttonProps={{ variant: 'danger-soft' }}
      confirm={{
        title: t('discard.title'),
        message: t('discard.message'),
        confirmLabel: t('discard.confirm'),
        cancelLabel: t('discard.cancel'),
      }}
      onConfirm={onDiscard}
      data-cy="flow-repair-discard"
    />
  );

  if (!repair) {
    return isError ? (
      <StatusAlert status="danger">
        <span className="flex flex-wrap items-center gap-2">
          {t('loadError')}
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void refetch()}
            isPending={isFetching}
            data-cy="flow-repair-retry"
          >
            {t('retry')}
          </Button>
          {/* Trying again never helps when the key of the server has changed. */}
          {discardButton}
        </span>
      </StatusAlert>
    ) : (
      <div className="flex items-center justify-center p-8">
        <Spinner size="lg" />
      </div>
    );
  }

  const count = repair.problems.length;
  return (
    <FlowRepairScreen
      owner={owner}
      source={repair}
      notice={
        <StatusAlert status="danger" title={t('stopped.title')} data-cy="flow-stopped-notice">
          {count > 0 ? t('stopped.description', { date, count }) : t('stopped.noProblems', { date })}
        </StatusAlert>
      }
      actions={discardButton}
      onShowOnCanvas={onShowOnCanvas}
      onHasPastedText={onHasPastedText}
    />
  );
}
