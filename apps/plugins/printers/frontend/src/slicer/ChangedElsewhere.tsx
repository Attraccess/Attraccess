// Another tab or device changed the project: what is shown here is not what would be sliced. Used by ProjectEditor.
import { useState } from 'react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';

export function ChangedElsewhere({ onReload }: { onReload: () => Promise<unknown> }) {
  const { t, language } = usePrinterTranslations();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reload = async () => {
    setBusy(true);
    setError(null);
    await onReload().catch((failure) => setError(errorText(failure, language)));
    setBusy(false);
  };
  return (
    <StatusAlert role="alert" status="warning" title={t('slicer.changed.title')} data-cy="printers-slicer-changed">
      <span className="pr:flex pr:flex-col pr:items-start pr:gap-2">
        {error ?? t('slicer.changed.text')}
        <Button size="sm" variant="secondary" onPress={() => void reload()} isPending={busy}>
          {t('slicer.changed.reload')}
        </Button>
      </span>
    </StatusAlert>
  );
}
