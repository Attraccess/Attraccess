import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { useCallback } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import { useBeforeUnloadWhileDirty } from '../../resources/details/flows/useBeforeUnloadWhileDirty';
import { useFormTranslations } from './useFormTranslations';

/** Asks before the form is left with unsaved changes; reload and close get the browser's own question. */
export function UnsavedChangesGuard({ isDirty }: Readonly<{ isDirty: boolean }>) {
  const { t } = useFormTranslations();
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
      title={t('unsaved.title')}
      action={{ label: t('unsaved.leave'), onPress: () => blocker.proceed?.(), 'data-cy': 'device-unsaved-leave' }}
      closeLabel={t('unsaved.stay')}
      data-cy="device-unsaved-dialog"
    >
      {t('unsaved.text')}
    </StatusDialog>
  );
}
