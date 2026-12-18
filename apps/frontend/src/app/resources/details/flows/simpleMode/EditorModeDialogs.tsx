import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import type { FlowOwner } from '../flowOwner';
import { SimpleModeRemovalList } from './SimpleModeRemovalList';
import type { ModeDialog } from './useEditorModeSwitch';
import { useSimpleModeTranslations } from './useSimpleModeTranslations';

interface Props {
  owner: FlowOwner;
  dialog: ModeDialog | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The questions of a switch: save the changes first (or drop them when they cannot be saved), and remove what simple
 * mode cannot show.
 */
export function EditorModeDialogs({ owner, dialog, onConfirm, onCancel }: Readonly<Props>) {
  const { t } = useSimpleModeTranslations();
  if (dialog?.kind === 'removal') {
    return (
      <StatusDialog
        isOpen
        onClose={onCancel}
        status="warning"
        title={t('mode.removal.title')}
        action={{ label: t('mode.removal.confirm'), onPress: onConfirm, 'data-cy': 'simple-mode-removal-confirm' }}
        closeLabel={t('mode.removal.cancel')}
        data-cy="simple-mode-removal-dialog"
      >
        <div className="flex flex-col gap-2">
          <p>{t('mode.removal.description')}</p>
          <SimpleModeRemovalList owner={owner} graph={dialog.graph} removed={dialog.removed} />
        </div>
      </StatusDialog>
    );
  }
  if (dialog?.kind === 'discard') {
    return (
      <StatusDialog
        isOpen
        onClose={onCancel}
        status="warning"
        title={t('mode.incomplete.title')}
        action={{ label: t('mode.incomplete.confirm'), onPress: onConfirm, 'data-cy': 'simple-mode-discard-confirm' }}
        closeLabel={t('mode.incomplete.cancel')}
        data-cy="simple-mode-discard-dialog"
      >
        {t('mode.incomplete.description')}
      </StatusDialog>
    );
  }
  return (
    <StatusDialog
      isOpen={dialog?.kind === 'unsaved'}
      onClose={onCancel}
      status="warning"
      title={t('mode.unsaved.title')}
      action={{ label: t('mode.unsaved.confirm'), onPress: onConfirm, 'data-cy': 'simple-mode-unsaved-confirm' }}
      closeLabel={t('mode.unsaved.cancel')}
      data-cy="simple-mode-unsaved-dialog"
    >
      {t('mode.unsaved.description')}
    </StatusDialog>
  );
}
