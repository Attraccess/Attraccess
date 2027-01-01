import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_DE from '../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../global-translations/api-errors.en.json';
import { toApiErrorNotice } from '../app/unauthorized/apiErrorNotice';
import { getLicenseRefusal } from '../utils/apiError';
import { LicenseRefusalToastDescription } from './licenseRefusal/LicenseRefusalToastDescription';
import { LicenseRefusalToastTitle } from './licenseRefusal/LicenseRefusalToastTitle';

/** What `useToastMessage().apiError` says, on the page: for forms where a toast would cover the buttons. */
export function ApiErrorAlert({ error }: Readonly<{ error: unknown }>) {
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  const refusal = getLicenseRefusal(error);
  if (refusal) {
    return (
      <StatusAlert status="danger" role="alert" title={<LicenseRefusalToastTitle refusal={refusal} />}>
        <LicenseRefusalToastDescription refusal={refusal} />
      </StatusAlert>
    );
  }
  const { title, description } = toApiErrorNotice(error, t, tExists);
  return (
    <StatusAlert status="danger" role="alert" title={title}>
      {description}
    </StatusAlert>
  );
}
