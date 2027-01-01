import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { CopyIcon } from 'lucide-react';
import { getBaseUrl } from '../../../api';
import { useToastMessage } from '../../../components/toastProvider';
import { CauseExplanation } from './CauseExplanation';
import { conclude, type ReaderFinding, type SiteFinding } from './findings';
import { supportReport } from './supportReport';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

interface HelpResultProps {
  site: SiteFinding | null;
  reader: ReaderFinding | null;
}

/** Step 3: the cause with its next steps, or that everything is fine, and the text for the support. */
export function HelpResult({ site, reader }: Readonly<HelpResultProps>) {
  const { t } = useConnectionHelpTranslations();
  const toast = useToastMessage();
  const causes = conclude(site, reader);
  const fine = reader?.source === 'device' && reader.connected ? 'readerFine' : 'fine';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(supportReport(getBaseUrl(), site, reader, causes));
      toast.success({ title: t('copied') });
    } catch {
      toast.error({ title: t('copyFailed') });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {causes.length === 0 && (
        <StatusAlert status="success" title={t(`result.${fine}.title`)} data-cy="connection-help-fine">
          {t(`result.${fine}.text`)}
        </StatusAlert>
      )}
      {causes.length > 1 && <p>{t('result.several')}</p>}
      {causes.map((cause) => (
        <CauseExplanation key={cause} cause={cause} />
      ))}
      <Button variant="secondary" onPress={copy} className="self-start" data-cy="connection-help-copy">
        <CopyIcon className="w-4 h-4" />
        {t('actions.copy')}
      </Button>
    </div>
  );
}
