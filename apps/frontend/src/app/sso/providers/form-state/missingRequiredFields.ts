import { CreateSsoProviderDtoWritable, SsoProviderType } from '@attraccess/react-query-client';
import { certificateBody } from '../certificateBody';

const REQUIRED_OIDC_FIELDS = ['issuer', 'authorizationURL', 'tokenURL', 'userInfoURL', 'clientId'] as const;
const REQUIRED_SAML_FIELDS = ['entryPoint', 'issuer', 'certificate'] as const;

const isBlank = (value: string | null | undefined) => !value?.trim();

/** The required fields without a value, named by their label's translation key, in form order. */
export function missingRequiredFields(formValues: CreateSsoProviderDtoWritable, isEditing: boolean): string[] {
  const missing: string[] = isBlank(formValues.name) ? ['name'] : [];
  if (formValues.type === SsoProviderType.OIDC) {
    const config = formValues.oidcConfiguration;
    missing.push(...REQUIRED_OIDC_FIELDS.filter((field) => isBlank(config?.[field])));
    // Left empty while editing, the stored secret stays.
    if (!isEditing && isBlank(config?.clientSecret)) missing.push('clientSecret');
  } else {
    const config = formValues.samlConfiguration;
    if (!isBlank(config?.logoutURL) && isBlank(config?.idpIssuer)) missing.push('idpIssuer');
    missing.push(
      ...REQUIRED_SAML_FIELDS.filter((field) =>
        isBlank(field === 'certificate' ? certificateBody(config?.certificate) : config?.[field]),
      ),
    );
  }
  return missing;
}
