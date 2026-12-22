import { useEffect, useRef } from 'react';
import {
  Button,
  ConfirmableButton,
  StatusAlert,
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
  const barRef = useRef<HTMLDivElement>(null);
  // Set when the user presses "Edit" or "Stop editing": the button pressed goes away, so focus moves on with the mode.
  const focusAfterChange = useRef(false);
  const mode = session?.mode;
  const isEntering = session?.isEntering ?? false;
  useEffect(() => {
    if (!focusAfterChange.current || mode === 'loading' || isEntering) return;
    focusAfterChange.current = false;
    const bar = barRef.current;
    (bar?.querySelector<HTMLElement>('[data-cy="flow-edit-start"], [data-cy="flow-edit-stop"]') ?? bar)?.focus();
  }, [mode, isEntering]);
  if (!session || session.mode === 'loading') return null;

  const enter = () => {
    focusAfterChange.current = true;
    return session.enter();
  };
  const leave = async () => {
    focusAfterChange.current = true;
    await session.leave();
  };
  // "Replace and edit": once edit mode started, the editor starts again from the saved flow, which entering loaded.
  // Refused (someone else took the flow), the unsaved changes stay on the page.
  const replaceAndEnter = async () => {
    if (await enter()) onDiscarded();
  };
  const discardAndStop = async () => {
    onDiscarded();
    await leave();
  };

  return (
    <div ref={barRef} tabIndex={-1} className="outline-none">
      {session.mode === 'locked' && session.holder ? (
        <StatusAlert status="warning" title={t('locked.title')} data-cy="flow-edit-locked">
          {t('locked.description', {
            name: session.holder.displayName,
            time: formatClockTime(session.holder.since, language),
          })}
        </StatusAlert>
      ) : null}
      {session.mode === 'view' ? (
        <StatusAlert status="accent" title={t('view.title')} data-cy="flow-edit-view-only">
          <span className="flex flex-wrap items-center gap-2">
            {t('view.description')}
            {/* Edit mode starts from the saved flow; unsaved changes left on the page (a lost lease) are replaced. */}
            <ConfirmableButton
              label={t('view.edit')}
              status="warning"
              confirm={{
                title: t('view.replace.title'),
                message: t('view.replace.message'),
                confirmLabel: t('view.replace.confirm'),
                cancelLabel: t('view.replace.cancel'),
                'data-cy': 'flow-edit-replace-dialog',
                confirmDataCy: 'flow-edit-replace',
              }}
              onConfirm={replaceAndEnter}
              renderActivator={(open, { label }) => (
                <Button
                  size="sm"
                  variant="primary"
                  isPending={session.isEntering}
                  onPress={() => (bridge.current?.isDirty ? open() : void enter())}
                  data-cy="flow-edit-start"
                >
                  <PencilIcon size={14} />
                  {label}
                </Button>
              )}
            />
          </span>
        </StatusAlert>
      ) : null}
      {session.mode === 'edit' ? (
        <StatusAlert status="warning" title={t('edit.title')} data-cy="flow-edit-paused">
          <span className="flex flex-wrap items-center gap-2">
            {t('edit.description')}
            {/* Asks only when the editor holds unsaved changes; without them it stops at once. */}
            <ConfirmableButton
              label={t('edit.stop')}
              status="warning"
              confirm={{
                title: t('edit.discard.title'),
                message: t('edit.discard.message'),
                confirmLabel: t('edit.discard.confirm'),
                cancelLabel: t('edit.discard.cancel'),
                'data-cy': 'flow-edit-discard-dialog',
                confirmDataCy: 'flow-edit-discard',
              }}
              onConfirm={discardAndStop}
              renderActivator={(open, { label }) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => (bridge.current?.isDirty ? open() : void leave())}
                  data-cy="flow-edit-stop"
                >
                  {label}
                </Button>
              )}
            />
          </span>
        </StatusAlert>
      ) : null}
    </div>
  );
}
