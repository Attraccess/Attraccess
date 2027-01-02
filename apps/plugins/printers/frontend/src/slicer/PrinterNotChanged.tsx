// Another printer was chosen, but what is shown could not be saved first. Used by ProjectEditor.
import { useState } from 'react';
import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';

export function PrinterNotChanged({
  reason,
  onReload,
  onClose,
}: {
  /** Why the save failed. */
  reason: unknown;
  onReload: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const code = reason instanceof PrintersApiError ? reason.code : undefined;
  // Trying again never helps with these: only loading the file anew does.
  const isStale = code === 'project_changed' || code === 'invalid_project';

  const reload = async () => {
    setBusy(true);
    setFailed(null);
    await onReload().then(onClose, (failure) => setFailed(errorText(failure, language)));
    setBusy(false);
  };

  const why = () => {
    if (code === 'project_changed') return t('slicer.printer.changedElsewhere');
    if (code === 'invalid_project') return t('slicer.changed.unsavable');
    return `${t('slicer.prepare.notSaved')} ${errorText(reason, language)}`;
  };

  return (
    <StatusDialog
      isOpen
      status="warning"
      title={t('slicer.printer.notChanged')}
      onClose={onClose}
      action={isStale ? { label: t('slicer.changed.reload'), isPending: busy, onPress: reload } : undefined}
    >
      {failed ?? why()}
    </StatusDialog>
  );
}
