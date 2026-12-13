import { Spinner } from '@heroui/react';
import { ConfirmableButton, StatusAlert, useFormatDateTime } from '@attraccess/plugins-frontend-ui';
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
}

/** The repair screen of a flow that an update stopped. */
export function StoppedFlowRepair({ owner, stopped, onShowOnCanvas }: Readonly<Props>) {
  const { t, tExists } = useFlowRepairTranslations();
  const toast = useToastMessage();
  const date = useFormatDateTime(stopped.stoppedAt);
  const { data: repair, isError } = useFlowRepairQuery(owner, true);
  const discard = useDiscardFlowRepair(owner);

  const onDiscard = async () => {
    try {
      await discard();
      toast.success({ title: t('discard.done') });
    } catch (error) {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
      throw error;
    }
  };

  if (!repair) {
    return isError ? (
      <StatusAlert status="danger">{t('loadError')}</StatusAlert>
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
      actions={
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
      }
      onShowOnCanvas={onShowOnCanvas}
    />
  );
}
