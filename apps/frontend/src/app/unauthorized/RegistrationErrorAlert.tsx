import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { LicenseRefusalAlert } from '../../components/licenseRefusal/LicenseRefusalAlert';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import { getLicenseRefusal } from '../../utils/apiError';
import { toApiErrorNotice } from './apiErrorNotice';

/** Why a registration failed when no single field is the cause: too many attempts, mail, network or the license. */
export function RegistrationErrorAlert({ error }: Readonly<{ error: unknown }>) {
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  const refusal = getLicenseRefusal(error);
  if (refusal) return <LicenseRefusalAlert refusal={refusal} />;

  const { title, description } = toApiErrorNotice(error, t, tExists);
  return (
    <Alert status="danger" role="alert" data-cy="registration-form-error">
      <AlertContent>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription className="wrap-break-word">{description}</AlertDescription>
      </AlertContent>
    </Alert>
  );
}
