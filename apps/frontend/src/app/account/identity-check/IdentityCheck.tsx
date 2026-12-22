import { Skeleton } from '@heroui/react';
import { SelectableCardList, useTranslations } from '@attraccess/plugins-frontend-ui';
import { SelfIdentityCheckMethod, SelfIdentityCheckRequirement } from '@attraccess/react-query-client';
import type { AccountSection } from '../accountSections';
import { CurrentPasswordFields } from './CurrentPasswordFields';
import { PasskeyConfirmation } from './PasskeyConfirmation';
import { SsoConfirmation } from './SsoConfirmation';
import type { IdentityCheckState } from './useIdentityCheck';
import de from './de.json';
import en from './en.json';

interface IdentityCheckProps {
  state: IdentityCheckState;
  /** The part of the account page this check belongs to. */
  section: AccountSection;
}

/** Asks the user to prove who they are before a change, with the methods the server offers them. */
export function IdentityCheck({ state, section }: Readonly<IdentityCheckProps>) {
  const { t } = useTranslations({ en, de });
  const { options, check, setCheck, hasLoadError } = state;

  if (hasLoadError) {
    return (
      <p role="alert" className="text-sm text-danger">
        {t('loadFailed')}
      </p>
    );
  }
  if (!options) return <Skeleton className="h-10 w-full" />;
  if (options.requirement === SelfIdentityCheckRequirement.NOT_REQUIRED) return null;
  if (options.requirement === SelfIdentityCheckRequirement.UNAVAILABLE) {
    return <p className="text-sm text-muted">{t('noLocalPassword')}</p>;
  }

  return (
    <div role="group" aria-label={t('title')} className="flex flex-col gap-4" data-cy={`identity-check-${section}`}>
      <div>
        <div className="text-sm font-medium">{t('title')}</div>
        <div className="text-sm text-muted">{t('description')}</div>
      </div>

      {options.methods.length > 1 && (
        <SelectableCardList
          aria-label={t('methodLabel')}
          selectionMode="single"
          items={options.methods}
          getItemId={(method) => method}
          getItemTextValue={(method) => t(`methods.${method}`)}
          renderItem={(method) => <span className="text-sm font-medium">{t(`methods.${method}`)}</span>}
          selectedId={check?.method ?? null}
          onSelectionChange={(method) => method && setCheck({ method: method as SelfIdentityCheckMethod })}
        />
      )}

      {check?.method === SelfIdentityCheckMethod.PASSWORD && (
        <CurrentPasswordFields
          currentPassword={check.currentPassword ?? ''}
          onCurrentPasswordChange={(currentPassword) => setCheck({ ...check, currentPassword })}
          twoFactorCodeRequired={options.twoFactorCodeRequired}
          twoFactorCode={check.twoFactorCode ?? ''}
          onTwoFactorCodeChange={(twoFactorCode) => setCheck({ ...check, twoFactorCode })}
          dataCyPrefix={`identity-check-${section}`}
        />
      )}
      {check?.method === SelfIdentityCheckMethod.PASSKEY && (
        <PasskeyConfirmation
          isConfirmed={Boolean(check.passkeyResponse)}
          onConfirmed={(passkeyResponse) => setCheck({ ...check, passkeyResponse })}
        />
      )}
      {check?.method === SelfIdentityCheckMethod.SSO && options.ssoProvider && (
        <SsoConfirmation provider={options.ssoProvider} isConfirmed={options.ssoConfirmed} section={section} />
      )}
    </div>
  );
}
