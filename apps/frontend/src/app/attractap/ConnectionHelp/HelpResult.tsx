import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useGetCurrentVersion } from '@attraccess/react-query-client';
import { CopyIcon } from 'lucide-react';
import { getBaseUrl } from '../../../api';
import { copyText } from '../../../components/licenseRequest/copyText';
import { useCopyToClipboard } from '../../../hooks/useCopyToClipboard';
import { CauseExplanation } from './CauseExplanation';
import { conclude, verdictWithoutCause, type ReaderFinding, type SiteFinding, type Verdict } from './findings';
import { supportReport } from './supportReport';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const VERDICT_STATUS = {
  readerFine: 'success',
  connectedElsewhere: 'accent',
  waiting: 'success',
  unclear: 'accent',
  siteFine: 'success',
  siteIncomplete: 'warning',
  unchecked: 'accent',
} as const satisfies Record<Verdict, string>;

interface HelpResultProps {
  site: SiteFinding | null;
  reader: ReaderFinding | null;
}

/** Step 3: the cause with its next steps, or that everything is fine, and the text for the support. */
export function HelpResult({ site, reader }: Readonly<HelpResultProps>) {
  const { t } = useConnectionHelpTranslations();
  const copyToClipboard = useCopyToClipboard({ title: t('copyFailed') }, copyText);
  const { data: info } = useGetCurrentVersion();
  const causes = conclude(site, reader);
  const verdict = verdictWithoutCause(site, reader);
  const copy = () =>
    copyToClipboard(
      supportReport({
        baseUrl: getBaseUrl(),
        version: info?.version,
        site,
        reader,
        result: causes.join(', ') || `no cause (${verdict})`,
      }),
      { title: t('copied') },
    );

  return (
    <div className="flex flex-col gap-6">
      {causes.length === 0 && (
        <StatusAlert
          status={VERDICT_STATUS[verdict]}
          title={t(`result.${verdict}.title`)}
          data-cy="connection-help-verdict"
        >
          {t(`result.${verdict}.text`)}
        </StatusAlert>
      )}
      {causes.length > 1 && <p>{t('result.several')}</p>}
      {causes.map((cause, index) => (
        <CauseExplanation key={cause} cause={cause} number={causes.length > 1 ? index + 1 : undefined} />
      ))}
      <Button variant="secondary" onPress={copy} className="self-start" data-cy="connection-help-copy">
        <CopyIcon className="w-4 h-4" />
        {t('actions.copy')}
      </Button>
    </div>
  );
}
