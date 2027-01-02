import { SsoProviderType, type CreateSsoProviderDtoWritable, type SsoProvider } from '@attraccess/react-query-client';
import {
  buildRoleMappingEntries,
  defaultProviderValues,
  getDefaultOidcConfiguration,
  getDefaultSamlConfiguration,
  type RoleMappingEntry,
} from '../formDefaults';
import { listValue, oidcFormValues, samlFormValues } from './providerFormValues';

/** Everything the provider editor edits; the lists and role mappings have controls of their own. */
export interface ProviderForm {
  formValues: CreateSsoProviderDtoWritable;
  scopes: string[];
  usernameClaimPaths: string[];
  emailClaimPaths: string[];
  emailAttributeKeys: string[];
  roleClaimPaths: string[];
  roleAttributeKeys: string[];
  oidcRoleMappingEntries: RoleMappingEntry[];
  samlRoleMappingEntries: RoleMappingEntry[];
}

export const EMPTY_PROVIDER_FORM: ProviderForm = {
  formValues: defaultProviderValues,
  scopes: [],
  usernameClaimPaths: [],
  emailClaimPaths: [],
  emailAttributeKeys: [],
  roleClaimPaths: [],
  roleAttributeKeys: [],
  oidcRoleMappingEntries: [],
  samlRoleMappingEntries: [],
};

const mappingEntries = (mappings: unknown) =>
  buildRoleMappingEntries((mappings ?? undefined) as Record<string, string[]> | undefined);

/** The editor's values for a stored provider. Write-only secrets start empty. */
export function providerForm(provider: SsoProvider): ProviderForm {
  const oidc = provider.type === SsoProviderType.OIDC ? provider.oidcConfiguration : undefined;
  const saml = provider.type === SsoProviderType.SAML ? provider.samlConfiguration : undefined;
  return {
    formValues: {
      name: provider.name,
      type: provider.type as SsoProviderType,
      oidcConfiguration: oidc ? oidcFormValues(oidc) : getDefaultOidcConfiguration(),
      samlConfiguration: saml ? samlFormValues(saml) : getDefaultSamlConfiguration(),
    },
    scopes: listValue(oidc?.scopes),
    usernameClaimPaths: listValue(oidc?.usernameClaimPaths),
    emailClaimPaths: listValue(oidc?.emailClaimPaths),
    roleClaimPaths: listValue(oidc?.roleClaimPaths),
    oidcRoleMappingEntries: mappingEntries(oidc?.roleMappings),
    emailAttributeKeys: listValue(saml?.emailAttributeKeys),
    roleAttributeKeys: listValue(saml?.roleAttributeKeys),
    samlRoleMappingEntries: mappingEntries(saml?.roleMappings),
  };
}
