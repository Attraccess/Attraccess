import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { FlowOwner } from '../flowOwner';
import type { CheckedDocument } from './flowDocument';
import { FlowRepairScreen } from './FlowRepairScreen';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  file: CheckedDocument;
  onClose: () => void;
  onShowOnCanvas: (checked: CheckedDocument) => void;
}

/** The repair screen of a flow file that cannot be imported as it is. */
export function RejectedFileRepair({ owner, file, onClose, onShowOnCanvas }: Readonly<Props>) {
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
        <Button variant="secondary" onPress={onClose} data-cy="flow-repair-close-file">
          {t('file.back')}
        </Button>
      }
      onShowOnCanvas={onShowOnCanvas}
    />
  );
}
