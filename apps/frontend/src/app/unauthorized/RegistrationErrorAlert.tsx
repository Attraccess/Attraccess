import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { LicenseRefusalAlert } from '../../components/licenseRefusal/LicenseRefusalAlert';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import { getApiErrorMessage, getLicenseRefusal } from '../../utils/apiError';
import { toApiErrorNotice } from './apiErrorNotice';
import de from './registrationForm.de.json';
import en from './registrationForm.en.json';

/** Errors whose own English text means nothing to a visitor. */
function toOwnErrorKey(error: unknown): string | null {
  // What `fetch` throws when there is no answer at all.
  if (error instanceof TypeError) return 'serverUnreachable';
  // The server's sentences for missing and incomplete mail settings. One has dots in it, so it cannot be a key of the
  // shared `api` translations.
  return /^SMTP (is not configured|configuration is incomplete)/.test(getApiErrorMessage(error as Error))
    ? 'mailNotConfigured'
    : null;
}

/** Why a registration failed when no single field is the cause: too many attempts, mail, network or the license. */
export function RegistrationErrorAlert({ error }: Readonly<{ error: unknown }>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const refusal = getLicenseRefusal(error);
  if (refusal) return <LicenseRefusalAlert refusal={refusal} />;

  const ownKey = toOwnErrorKey(error);
  const { title, description } = ownKey
    ? { title: t(`errors.${ownKey}.title`), description: t(`errors.${ownKey}.description`) }
    : toApiErrorNotice(error, t, tExists);
  return (
    <Alert status="danger" role="alert" data-cy="registration-form-error">
      <AlertContent>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription className="wrap-break-word">{description}</AlertDescription>
      </AlertContent>
    </Alert>
  );
}
