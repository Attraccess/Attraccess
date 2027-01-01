import { useEffect, useRef, useState } from 'react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { CommunityLicense } from './CommunityLicense';
import { LicenseKeyForm } from './LicenseKeyForm';
import { LicenseRequest } from './LicenseRequest';
import en from './en.json';
import de from './de.json';

type LicensePart = 'use' | 'community' | 'keyQuestion' | 'key' | 'request';

export type LicenseStepProps = {
  /** A valid license is there: pasted, or arrived from the license server. */
  isLicensed: boolean;
  /** The step is the open one. */
  isActive: boolean;
  /** The stored Application URL, for the license request. */
  url?: string | null;
  /** The license is saved, or the received one is confirmed. */
  onSuccess: () => void;
  /** Go on without a license. */
  onSkip: () => void;
  /** The API refused because an administrator exists. */
  onSetupClosed: () => void;
};

/** One question at a time: community license, a key, or a request for a license that arrives by itself. */
export function LicenseStep({
  isLicensed,
  isActive,
  url,
  onSuccess,
  onSkip,
  onSetupClosed,
}: Readonly<LicenseStepProps>) {
  const { t } = useTranslations({ en, de });
  const [part, setPart] = useState<LicensePart>('use');
  /** Where "Back" leads from the key form: it opens from two places. */
  const [keyOpenedFrom, setKeyOpenedFrom] = useState<LicensePart>('keyQuestion');
  const content = useRef<HTMLDivElement>(null);
  const partWasOpened = useRef(false);

  const open = (next: LicensePart) => {
    partWasOpened.current = true;
    setPart(next);
  };
  const openKeyForm = (from: LicensePart) => {
    setKeyOpenedFrom(from);
    open('key');
  };

  // The pressed button is gone with the part it belonged to: keyboard and screen reader go on at the new part.
  useEffect(() => {
    if (!partWasOpened.current) return;
    partWasOpened.current = false;
    content.current?.focus();
  }, [part]);

  // An arriving license takes the focused control away with the open part.
  useEffect(() => {
    if (isLicensed && isActive && document.activeElement === document.body) {
      content.current?.focus({ preventScroll: true });
    }
  }, [isLicensed, isActive]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('subtitle')}</p>
      <div ref={content} tabIndex={-1} className="outline-none">
        {/* Always there: screen readers announce a change in a live region, not one that comes with its text. */}
        <div role="status">
          {isLicensed && (
            <StatusAlert status="success" title={t('received.title')}>
              {t('received.description')}
            </StatusAlert>
          )}
        </div>
        {isLicensed ? (
          <Button variant="primary" className="mt-4" onPress={onSuccess} data-cy="setup-license-next">
            {t('received.next')}
          </Button>
        ) : (
          <div className="flex flex-col gap-4" data-part={part}>
            {part === 'use' && (
              <>
                <p>{t('use.question')}</p>
                <div className="flex flex-wrap gap-2">
                  {/* The German label is wider than a small phone. */}
                  <Button
                    variant="primary"
                    className="h-auto min-h-10 max-w-full py-2 text-start whitespace-normal md:min-h-9"
                    onPress={() => open('community')}
                    data-cy="setup-license-non-profit"
                  >
                    {t('use.yes')}
                  </Button>
                  <Button variant="secondary" onPress={() => open('keyQuestion')} data-cy="setup-license-commercial">
                    {t('use.no')}
                  </Button>
                </div>
              </>
            )}
            {part === 'community' && (
              <CommunityLicense onSuccess={onSuccess} onBack={() => open('use')} onSetupClosed={onSetupClosed} />
            )}
            {part === 'keyQuestion' && (
              <>
                <h3 className="font-semibold">{t('keyQuestion.title')}</h3>
                <p>{t('keyQuestion.question')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onPress={() => openKeyForm('keyQuestion')}>
                    {t('keyQuestion.yes')}
                  </Button>
                  <Button variant="secondary" onPress={() => open('request')}>
                    {t('keyQuestion.no')}
                  </Button>
                  <Button variant="ghost" onPress={() => open('use')}>
                    {t('back')}
                  </Button>
                </div>
              </>
            )}
            {part === 'key' && (
              <LicenseKeyForm onSuccess={onSuccess} onBack={() => open(keyOpenedFrom)} onSetupClosed={onSetupClosed} />
            )}
            {part === 'request' && (
              <LicenseRequest
                isActive={isActive}
                url={url}
                onEnterKey={() => openKeyForm('request')}
                onSkip={onSkip}
                onBack={() => open('keyQuestion')}
                onSetupClosed={onSetupClosed}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
