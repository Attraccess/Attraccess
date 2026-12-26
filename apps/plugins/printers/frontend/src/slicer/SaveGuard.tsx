// Asks before the project is left inside the app while its last change could not be saved. Reloading and closing the
// tab are asked about by `useDraft`.
import { useCallback } from 'react';
import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';

export function SaveGuard({ isUnsaved }: { isUnsaved: boolean }) {
  const { t } = usePrinterTranslations();
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => isUnsaved && currentLocation.pathname !== nextLocation.pathname,
    [isUnsaved],
  );
  const blocker = useBlocker(shouldBlock);
  return (
    <StatusDialog
      isOpen={blocker.state === 'blocked'}
      onClose={() => blocker.reset?.()}
      status="warning"
      title={t('slicer.leave.title')}
      action={{ label: t('slicer.leave.leave'), onPress: () => blocker.proceed?.() }}
      closeLabel={t('slicer.leave.stay')}
      data-cy="printers-slicer-leave"
    >
      {t('slicer.leave.text')}
    </StatusDialog>
  );
}
