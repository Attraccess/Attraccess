import { useCallback } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import { StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useBeforeUnloadWhileDirty } from '../../../resources/details/flows/useBeforeUnloadWhileDirty';
import en from './en.json';
import de from './de.json';

/**
 * Keeps unsaved SCADA feed edits from being lost: leaving the page, also through the server form's Update or
 * Cancel, asks in a dialog; reload and close get the browser's own prompt.
 */
export function ScadaFeedUnsavedChangesGuard({ isDirty }: Readonly<{ isDirty: boolean }>) {
  const { t } = useTranslations({ en, de });
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => isDirty && currentLocation.pathname !== nextLocation.pathname,
    [isDirty],
  );
  const blocker = useBlocker(shouldBlock);
  useBeforeUnloadWhileDirty(isDirty);

  return (
    <StatusDialog
      isOpen={blocker.state === 'blocked'}
      onClose={() => blocker.reset?.()}
      status="warning"
      title={t('unsavedChanges.title')}
      action={{
        label: t('unsavedChanges.leave'),
        onPress: () => blocker.proceed?.(),
        'data-cy': 'scada-feed-unsaved-changes-leave',
      }}
      closeLabel={t('unsavedChanges.stay')}
      closeDataCy="scada-feed-unsaved-changes-stay"
      data-cy="scada-feed-unsaved-changes-dialog"
    >
      {t('unsavedChanges.description')}
    </StatusDialog>
  );
}
