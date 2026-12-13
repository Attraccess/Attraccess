import { Button, ConfirmableButton, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { FlowOwner } from '../flowOwner';
import type { CheckedDocument } from './flowDocument';
import { FlowRepairScreen } from './FlowRepairScreen';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  file: CheckedDocument;
  /** Going back loses the text. */
  hasPastedText: boolean;
  onClose: () => void;
  onShowOnCanvas: (checked: CheckedDocument) => void;
  onHasPastedText: (hasText: boolean) => void;
}

/** The repair screen of a flow file that cannot be imported as it is. */
export function RejectedFileRepair(props: Readonly<Props>) {
  const { owner, file, hasPastedText, onClose, onShowOnCanvas, onHasPastedText } = props;
  const { t } = useFlowRepairTranslations();
  return (
    <FlowRepairScreen
      owner={owner}
      source={file}
      notice={
        <StatusAlert status="warning" title={t('file.title')} data-cy="flow-file-rejected-notice">
          {t('file.description')}
        </StatusAlert>
      }
      actions={
        hasPastedText ? (
          <ConfirmableButton
            label={t('file.back')}
            status="warning"
            buttonProps={{ variant: 'secondary' }}
            confirm={{
              title: t('file.backTitle'),
              message: t('file.backMessage'),
              confirmLabel: t('file.back'),
              cancelLabel: t('discard.cancel'),
            }}
            onConfirm={onClose}
            data-cy="flow-repair-close-file"
          />
        ) : (
          <Button variant="secondary" onPress={onClose} data-cy="flow-repair-close-file">
            {t('file.back')}
          </Button>
        )
      }
      onShowOnCanvas={onShowOnCanvas}
      onHasPastedText={onHasPastedText}
    />
  );
}
