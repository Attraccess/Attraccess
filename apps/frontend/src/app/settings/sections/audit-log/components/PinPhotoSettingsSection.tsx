import { LabeledSwitch, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from '../en.json';
import de from '../de.json';

interface PinPhotoSettingsSectionProps {
  isAllowed: boolean;
  isNoticeShown: boolean;
  isDisabled: boolean;
  onAllowedChange: (isAllowed: boolean) => void;
  onNoticeChange: (isShown: boolean) => void;
}

/** What applies to photos after a wrong PIN on every iPad. */
export function PinPhotoSettingsSection({
  isAllowed,
  isNoticeShown,
  isDisabled,
  onAllowedChange,
  onNoticeChange,
}: Readonly<PinPhotoSettingsSectionProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <section className="space-y-4" data-cy="audit-pin-photos">
      <div>
        <h3 className="font-semibold">{t('pinPhotos.title')}</h3>
        <p className="mt-1 text-sm text-muted">{t('pinPhotos.description')}</p>
      </div>
      <LabeledSwitch isSelected={isAllowed} isDisabled={isDisabled} onChange={onAllowedChange}>
        <div>
          <p className="font-medium">{t('pinPhotos.allowed')}</p>
          <p className="mt-1 text-sm text-muted">{t('pinPhotos.allowedHint')}</p>
        </div>
      </LabeledSwitch>
      <LabeledSwitch isSelected={isNoticeShown} isDisabled={isDisabled || !isAllowed} onChange={onNoticeChange}>
        <div>
          <p className="font-medium">{t('pinPhotos.notice')}</p>
          <p className="mt-1 text-sm text-muted">{t('pinPhotos.noticeHint')}</p>
        </div>
      </LabeledSwitch>
      {isAllowed && (
        <StatusAlert status={isNoticeShown ? 'default' : 'warning'}>
          {!isNoticeShown && `${t('pinPhotos.noNotice')} `}
          {t('pinPhotos.responsibility')}
        </StatusAlert>
      )}
    </section>
  );
}
