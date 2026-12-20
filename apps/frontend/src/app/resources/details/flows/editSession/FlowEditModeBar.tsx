import { useState } from 'react';
import {
  Button,
  StatusAlert,
  StatusDialog,
  useTranslations,
  useTranslationState,
} from '@attraccess/plugins-frontend-ui';
import { PencilIcon } from 'lucide-react';
import type { EditorBridge } from '../editorBridge';
import { useOptionalFlowEditSession } from './flowEditSessionContext';
import { formatClockTime } from './formatClockTime';
import de from './de.json';
import en from './en.json';

interface Props {
  /** The editor below (wizard or canvas): whether it holds unsaved changes. */
  bridge: EditorBridge;
  /** Unsaved changes were thrown away on "Stop editing": the page shows the saved flow again. */
  onDiscarded: () => void;
}

/** Above a flow editor: whether the flow can only be viewed, is edited here (and paused), or is edited by someone else. */
export function FlowEditModeBar({ bridge, onDiscarded }: Readonly<Props>) {
  const session = useOptionalFlowEditSession();
  const { t } = useTranslations({ en, de });
  const language = useTranslationState((state) => state.language);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  if (!session || session.mode === 'loading') return null;

  if (session.mode === 'locked' && session.holder) {
    return (
      <StatusAlert status="warning" title={t('locked.title')} data-cy="flow-edit-locked">
        {t('locked.description', {
          name: session.holder.displayName,
          time: formatClockTime(session.holder.since, language),
        })}
      </StatusAlert>
    );
  }

  if (session.mode === 'view') {
    return (
      <StatusAlert status="accent" title={t('view.title')} data-cy="flow-edit-view-only">
        <span className="flex flex-wrap items-center gap-2">
          {t('view.description')}
          <Button
            size="sm"
            variant="primary"
            isPending={session.isEntering}
            onPress={() => void session.enter()}
            data-cy="flow-edit-start"
          >
            <PencilIcon size={14} />
            {t('view.edit')}
          </Button>
        </span>
      </StatusAlert>
    );
  }

  const stop = () => {
    if (bridge.current?.isDirty) {
      setConfirmDiscard(true);
      return;
    }
    void session.leave();
  };
  const discardAndStop = () => {
    setConfirmDiscard(false);
    onDiscarded();
    void session.leave();
  };

  return (
    <>
      <StatusAlert status="warning" title={t('edit.title')} data-cy="flow-edit-paused">
        <span className="flex flex-wrap items-center gap-2">
          {t('edit.description')}
          <Button size="sm" variant="secondary" onPress={stop} data-cy="flow-edit-stop">
            {t('edit.stop')}
          </Button>
        </span>
      </StatusAlert>
      <StatusDialog
        isOpen={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        status="warning"
        title={t('edit.discard.title')}
        action={{ label: t('edit.discard.confirm'), onPress: discardAndStop, 'data-cy': 'flow-edit-discard' }}
        closeLabel={t('edit.discard.cancel')}
        data-cy="flow-edit-discard-dialog"
      >
        {t('edit.discard.message')}
      </StatusDialog>
    </>
  );
}
