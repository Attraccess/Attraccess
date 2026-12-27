// Holds the person back from leaving the project inside the app while its last change is not saved. A save that
// succeeds lets them go on without a question. Reloading and closing the tab are asked about by `useDraft`.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { useBlocker, type BlockerFunction, type Location } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';

/** How long a save may take before the person is asked while it is still under way. */
const ASK_AFTER_MS = 1000;

const at = ({ pathname, search }: Location) => `${pathname}${search}`;

export function SaveGuard({
  isUnsaved,
  save,
  isLeaving,
}: {
  isUnsaved: () => boolean;
  save: () => Promise<unknown>;
  /** Set while the person is on their way to another page and is held back. */
  isLeaving: RefObject<boolean>;
}) {
  const { t } = usePrinterTranslations();
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => {
      const isHeld = isUnsaved() && at(currentLocation) !== at(nextLocation);
      if (isHeld) isLeaving.current = true;
      return isHeld;
    },
    [isUnsaved, isLeaving],
  );
  const blocker = useBlocker(shouldBlock);
  const held = useRef(blocker);
  held.current = blocker;
  const isBlocked = blocker.state === 'blocked';
  const [isAsking, setAsking] = useState(false);

  useEffect(() => {
    if (blocker.state === 'unblocked') isLeaving.current = false;
  }, [blocker.state, isLeaving]);

  useEffect(() => {
    if (!isBlocked) return setAsking(false);
    let waiting = true;
    const ask = () => {
      if (waiting) setAsking(true);
    };
    const timer = setTimeout(ask, ASK_AFTER_MS);
    const leaveOnceSaved = async () => {
      do await save();
      while (waiting && isUnsaved());
      if (waiting) held.current.proceed?.();
    };
    void leaveOnceSaved().catch(ask);
    return () => {
      waiting = false;
      clearTimeout(timer);
    };
  }, [isBlocked, save, isUnsaved]);

  return (
    <StatusDialog
      isOpen={isBlocked && isAsking}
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
