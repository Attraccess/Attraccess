import { useId } from 'react';
import { Button, I18nTransComponent, useTranslations } from '@attraccess/plugins-frontend-ui';
import { COMMUNITY_LICENSE_KEY, LICENSE_URL } from '../../../../components/CommunityLicenseButton';
import { useSaveSetupLicense } from './useSaveSetupLicense';
import en from './en.json';
import de from './de.json';

/** The short version of LICENSE.md, sections 2, 3 and 5: change it together with the license. */
const SUMMARY = ['free', 'size', 'commercial', 'trial', 'sharing', 'plugins'] as const;

interface CommunityLicenseProps {
  onSuccess: () => void;
  onBack: () => void;
}

/** Private hobby use and small, proven non-profits: agreeing to the terms stores the license at once. */
export function CommunityLicense({ onSuccess, onBack }: Readonly<CommunityLicenseProps>) {
  const { t } = useTranslations({ en, de });
  const { save, isSaving } = useSaveSetupLicense(onSuccess);
  const summaryTitleId = useId();

  return (
    <>
      <h3 className="font-semibold">{t('community.title')}</h3>
      <div className="flex flex-col gap-1">
        <p id={summaryTitleId}>{t('community.summary.title')}</p>
        <ul aria-labelledby={summaryTitleId} className="list-disc space-y-1 pl-5 text-sm">
          {SUMMARY.map((point) => (
            <li key={point}>{t(`community.summary.${point}`)}</li>
          ))}
        </ul>
      </div>
      <p>
        <I18nTransComponent
          t={t}
          i18nKey="community.question"
          components={{
            link: (
              <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-link underline">
                LICENSE.md
              </a>
            ),
          }}
        />
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          isPending={isSaving}
          onPress={() => save(COMMUNITY_LICENSE_KEY)}
          data-cy="setup-license-community-confirm"
        >
          {t('community.confirm')}
        </Button>
        <Button variant="ghost" isDisabled={isSaving} onPress={onBack}>
          {t('back')}
        </Button>
      </div>
    </>
  );
}
