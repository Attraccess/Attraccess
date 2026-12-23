import { Button, I18nTransComponent, useTranslations } from '@attraccess/plugins-frontend-ui';
import { COMMUNITY_LICENSE_KEY, LICENSE_URL } from '../../../../components/CommunityLicenseButton';
import { useSaveSetupLicense } from './useSaveSetupLicense';
import en from './en.json';
import de from './de.json';

interface CommunityLicenseProps {
  onSuccess: () => void;
  onBack: () => void;
}

/** Private and non-profit use: agreeing to the terms stores the license at once. */
export function CommunityLicense({ onSuccess, onBack }: Readonly<CommunityLicenseProps>) {
  const { t } = useTranslations({ en, de });
  const { save, isSaving } = useSaveSetupLicense(onSuccess);

  return (
    <>
      <h3 className="font-semibold">{t('community.title')}</h3>
      <p>
        <I18nTransComponent
          t={t}
          i18nKey="community.question"
          components={{
            link: (
              <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                LICENSE.md
              </a>
            ),
          }}
        />
      </p>
      <p className="text-sm text-muted">{t('community.commercialNotice')}</p>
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
