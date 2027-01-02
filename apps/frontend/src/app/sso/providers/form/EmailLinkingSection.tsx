import { Alert, AlertContent, AlertDescription, AlertTitle, Description } from '@heroui/react';
import { AlertStatusIcon, LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { SsoEmailLinking } from '@attraccess/react-query-client';
import en from '../en.json';
import de from '../de.json';

const REQUIREMENTS = ['trust', 'passwordStillNeeded', 'roles'] as const;

interface EmailLinkingSectionProps {
  value: SsoEmailLinking | undefined;
  onChange: (value: SsoEmailLinking) => void;
}

export function EmailLinkingSection({ value = SsoEmailLinking.OFF, onChange }: EmailLinkingSectionProps) {
  const { t } = useTranslations({ en, de });
  const enabled = value !== SsoEmailLinking.OFF;

  return (
    <section
      className="w-full flex flex-col gap-4 pt-6 border-t border-default-200"
      data-cy="sso-provider-form-oidc-email-linking-section"
    >
      <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
        {t('sections.oidcEmailLinking')}
      </h3>
      <p className="text-sm text-default-500">{t('emailLinking.description')}</p>

      <LabeledSwitch
        isSelected={enabled}
        onChange={(on) => onChange(on ? SsoEmailLinking.UNLINKED : SsoEmailLinking.OFF)}
        data-cy="sso-provider-form-oidc-email-linking-toggle"
      >
        <span className="text-sm">{t('emailLinking.enable')}</span>
      </LabeledSwitch>

      {enabled && (
        <>
          <div className="flex flex-col gap-1">
            <LabeledSwitch
              isSelected={value === SsoEmailLinking.RELINK}
              onChange={(on) => onChange(on ? SsoEmailLinking.RELINK : SsoEmailLinking.UNLINKED)}
              data-cy="sso-provider-form-oidc-email-relinking-toggle"
            >
              <span className="text-sm">{t('emailLinking.relink')}</span>
            </LabeledSwitch>
            <Description>{t('emailLinking.relinkHint')}</Description>
          </div>

          <Alert status="warning" data-cy="sso-provider-form-oidc-email-linking-requirements">
            <AlertStatusIcon status="warning" />
            <AlertContent>
              <AlertTitle>{t('emailLinking.requirements.title')}</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4 flex flex-col gap-1">
                  {REQUIREMENTS.map((key) => (
                    <li key={key}>{t(`emailLinking.requirements.${key}`)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </AlertContent>
          </Alert>
        </>
      )}
    </section>
  );
}
