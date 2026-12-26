import { Dispatch, SetStateAction, useCallback, useMemo, useState } from 'react';
import {
  CreateSsoProviderDtoWritable,
  Role,
  SsoProvider,
  SsoProviderType,
  UpdateSsoProviderDtoWritable,
  useCreateOneSsoProvider,
  useGetOneSsoProviderById,
  useUpdateOneSsoProvider,
  useGetAllSsoProvidersKey,
  useGetOneSsoProviderByIdKey,
  UseGetOneSsoProviderByIdKeyFn,
  useListRoles,
} from '@attraccess/react-query-client';
import { ensureOidcConfiguration, ensureSamlConfiguration, RoleMappingEntry } from './formDefaults';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useToastMessage } from '../../../components/toastProvider';
import { useServerFormValues } from '../../../hooks/useServerFormValues';
import { getApiErrorMessage } from '../../../utils/apiError';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { OpenIDConfiguration } from './discovery/OpenIDC.data';
import { hasRequiredSamlSigningMaterial } from './signingMaterial';
import en from './en.json';
import de from './de.json';
import { buildOidcPayload, buildSamlPayload } from './form-state/providerFormPayload';
import { missingRequiredFields } from './form-state/missingRequiredFields';
import { EMPTY_PROVIDER_FORM, providerForm, type ProviderForm } from './form-state/providerForm';

/**
 * Where the provider list lives — the Single sign-on settings section, and the target for cancel,
 * post-save and post-delete. The per-provider form hangs off `${SSO_PROVIDERS_LIST_PATH}/providers`.
 */
export const SSO_PROVIDERS_LIST_PATH = '/settings/sso';

type OidcField = keyof NonNullable<CreateSsoProviderDtoWritable['oidcConfiguration']>;
type SamlField = keyof NonNullable<CreateSsoProviderDtoWritable['samlConfiguration']>;
type SetList = Dispatch<SetStateAction<string[]>>;
type SetRoleMappings = Dispatch<SetStateAction<RoleMappingEntry[]>>;

/** The working copy of an SSO provider that the form page and its OIDC/SAML/role sections edit together. */
export interface SSOProviderFormApi {
  isEditing: boolean;
  isLoadingProvider: boolean;
  providerDetails: SsoProvider | undefined;
  formValues: CreateSsoProviderDtoWritable;
  setFormValues: Dispatch<SetStateAction<CreateSsoProviderDtoWritable>>;
  showClientSecret: boolean;
  setShowClientSecret: Dispatch<SetStateAction<boolean>>;
  showSamlProvisioningSecret: boolean;
  setShowSamlProvisioningSecret: Dispatch<SetStateAction<boolean>>;
  scopes: string[];
  setScopes: SetList;
  usernameClaimPaths: string[];
  setUsernameClaimPaths: SetList;
  emailClaimPaths: string[];
  setEmailClaimPaths: SetList;
  emailAttributeKeys: string[];
  setEmailAttributeKeys: SetList;
  roleClaimPaths: string[];
  setRoleClaimPaths: SetList;
  roleAttributeKeys: string[];
  setRoleAttributeKeys: SetList;
  roles: Role[] | undefined;
  isLoadingRoles: boolean;
  oidcRoleMappingEntries: RoleMappingEntry[];
  setOidcRoleMappingEntries: SetRoleMappings;
  samlRoleMappingEntries: RoleMappingEntry[];
  setSamlRoleMappingEntries: SetRoleMappings;
  isSamlProvider: boolean;
  isMutationPending: boolean;
  isSaveDisabled: boolean;
  /** Signing is needed, but the certificate and key entered or stored are no usable pair. */
  isSigningMaterialMissing: boolean;
  onAutoDiscovery: (config: OpenIDConfiguration) => void;
  setOidc: (field: OidcField, value: string | string[] | number | null) => void;
  setSaml: (field: SamlField, value: string) => void;
  copyValue: (value: string) => Promise<void>;
  handleSamlToggleChange: (field: SamlField, nextValue: boolean) => void;
  handleSelectChange: (value: SsoProviderType) => void;
  handleCancel: () => void;
  handleSubmit: () => Promise<void>;
}

export function useSSOProviderForm(providerId?: number): SSOProviderFormApi {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const isEditing = providerId !== undefined;
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [showSamlProvisioningSecret, setShowSamlProvisioningSecret] = useState(false);
  const queryClient = useQueryClient();
  const { data: roles, isLoading: isLoadingRoles } = useListRoles();

  const { success, error: showError, licenseRefusal } = useToastMessage();
  const createSSOProvider = useCreateOneSsoProvider(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [useGetAllSsoProvidersKey],
      });
    },
  });
  const updateSSOProvider = useUpdateOneSsoProvider(undefined, {
    onSuccess: (saved, { path }) => {
      // Known at once: a list edited on a provider reopened before the reload must build on what was just saved.
      queryClient.setQueryData(UseGetOneSsoProviderByIdKeyFn({ path: { id: path.id } }), saved);
      queryClient.invalidateQueries({
        queryKey: [useGetAllSsoProvidersKey],
      });
      queryClient.invalidateQueries({
        queryKey: [useGetOneSsoProviderByIdKey],
      });
    },
  });
  const { data: providerDetails, isLoading: isLoadingProvider } = useGetOneSsoProviderById(
    { path: { id: providerId as number } },
    undefined,
    {
      enabled: isEditing,
    },
  );

  const serverValues = useMemo(() => providerDetails && providerForm(providerDetails), [providerDetails]);
  const { values, setValues } = useServerFormValues({
    serverValues,
    emptyValues: EMPTY_PROVIDER_FORM,
    recordKey: providerId,
  });
  const {
    formValues,
    scopes,
    usernameClaimPaths,
    emailClaimPaths,
    emailAttributeKeys,
    roleClaimPaths,
    roleAttributeKeys,
    oidcRoleMappingEntries,
    samlRoleMappingEntries,
  } = values;
  const setters = useMemo(() => {
    const setterOf =
      <K extends keyof ProviderForm>(key: K): Dispatch<SetStateAction<ProviderForm[K]>> =>
      (action) =>
        setValues((previous) => ({
          ...previous,
          [key]: typeof action === 'function' ? action(previous[key]) : action,
        }));
    return {
      setFormValues: setterOf('formValues'),
      setScopes: setterOf('scopes'),
      setUsernameClaimPaths: setterOf('usernameClaimPaths'),
      setEmailClaimPaths: setterOf('emailClaimPaths'),
      setEmailAttributeKeys: setterOf('emailAttributeKeys'),
      setRoleClaimPaths: setterOf('roleClaimPaths'),
      setRoleAttributeKeys: setterOf('roleAttributeKeys'),
      setOidcRoleMappingEntries: setterOf('oidcRoleMappingEntries'),
      setSamlRoleMappingEntries: setterOf('samlRoleMappingEntries'),
    };
  }, [setValues]);
  const { setFormValues } = setters;

  const isSamlProvider = formValues.type === SsoProviderType.SAML;
  const isSamlSigningEnabled =
    isSamlProvider &&
    (!!formValues.samlConfiguration?.logoutURL?.trim() || (formValues.samlConfiguration?.signRequest ?? false));
  const isMutationPending = createSSOProvider.isPending || updateSSOProvider.isPending;
  const samlSigningMaterialsReady = hasRequiredSamlSigningMaterial({
    isSigningEnabled: isSamlSigningEnabled,
    storedCertificate: providerDetails?.samlConfiguration?.spSigningCertificate,
    storedKey: providerDetails?.samlConfiguration?.spSigningKeyEncryptionKeyId,
    inputCertificate: formValues.samlConfiguration?.spSigningCertificate,
    inputPrivateKey: formValues.samlConfiguration?.spSigningPrivateKey,
  });
  const isSaveDisabled = isMutationPending || !samlSigningMaterialsReady;

  const onAutoDiscovery = useCallback(
    (config: OpenIDConfiguration) => {
      setFormValues((prev) => ({
        ...prev,
        oidcConfiguration: {
          ...prev.oidcConfiguration,
          issuer: config.issuer,
          endSessionURL: typeof config.end_session_endpoint === 'string' ? config.end_session_endpoint : '',
          jwksURL: typeof config.jwks_uri === 'string' ? config.jwks_uri : '',
          signingAlgorithms: prev.oidcConfiguration?.signingAlgorithms ?? ['RS256'],
          authorizationURL: config.authorization_endpoint,
          tokenURL: config.token_endpoint,
          userInfoURL: config.userinfo_endpoint,
          // We don't get clientId and clientSecret from the discovery endpoint
          // Preserve existing values if they exist
          clientId: prev.oidcConfiguration?.clientId ?? '',
          clientSecret: prev.oidcConfiguration?.clientSecret ?? '',
        },
      }));
    },
    [setFormValues],
  );

  const setOidc = useCallback(
    (
      field: keyof NonNullable<CreateSsoProviderDtoWritable['oidcConfiguration']>,
      value: string | string[] | number | null,
    ) => {
      setFormValues((prev) => ({
        ...prev,
        oidcConfiguration: { ...ensureOidcConfiguration(prev.oidcConfiguration), [field]: value },
      }));
    },
    [setFormValues],
  );

  const setSaml = useCallback(
    (field: keyof NonNullable<CreateSsoProviderDtoWritable['samlConfiguration']>, value: string) => {
      setFormValues((prev) => ({
        ...prev,
        samlConfiguration: { ...ensureSamlConfiguration(prev.samlConfiguration), [field]: value },
      }));
    },
    [setFormValues],
  );

  const copyValue = useCallback(
    async (value: string) => {
      if (!value) {
        return;
      }

      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        showError({
          title: t('copyFailedTitle'),
          description: t('copyUnsupported'),
        });
        return;
      }

      try {
        await navigator.clipboard.writeText(value);
        success({
          title: t('copySuccessTitle'),
        });
      } catch (err) {
        showError({
          title: t('copyFailedTitle'),
          description: err instanceof Error ? err.message : t('copyFailedDesc'),
        });
      }
    },
    [showError, success, t],
  );

  const handleSamlToggleChange = useCallback(
    (field: keyof NonNullable<CreateSsoProviderDtoWritable['samlConfiguration']>, nextValue: boolean) => {
      setFormValues((prev) => ({
        ...prev,
        samlConfiguration: {
          ...ensureSamlConfiguration(prev.samlConfiguration),
          [field]: nextValue,
        },
      }));
    },
    [setFormValues],
  );

  const handleSelectChange = useCallback(
    (value: SsoProviderType) => {
      setFormValues((prev) => ({
        ...prev,
        type: value,
        oidcConfiguration:
          value === SsoProviderType.OIDC ? ensureOidcConfiguration(prev.oidcConfiguration) : prev.oidcConfiguration,
        samlConfiguration:
          value === SsoProviderType.SAML ? ensureSamlConfiguration(prev.samlConfiguration) : prev.samlConfiguration,
      }));
    },
    [setFormValues],
  );

  const handleCancel = useCallback(() => {
    navigate(SSO_PROVIDERS_LIST_PATH);
  }, [navigate]);

  const handleSubmit = useCallback(async () => {
    try {
      if (!samlSigningMaterialsReady) {
        showError({
          title: t('errorGeneric'),
          description: t('signingMaterialsMissing'),
        });
        return;
      }
      const missingFields = missingRequiredFields(formValues, isEditing);
      if (missingFields.length > 0) {
        showError({
          title: t('fillAllFields'),
          description: missingFields.map((field) => t(field)).join(', '),
        });
        return;
      }
      if (isEditing && providerId !== undefined) {
        const requestBody: UpdateSsoProviderDtoWritable = {
          name: formValues.name,
        };

        if (formValues.type === SsoProviderType.OIDC) {
          requestBody.oidcConfiguration = buildOidcPayload({
            formValues: formValues,
            scopes,
            usernameClaimPaths,
            emailClaimPaths,
            roleClaimPaths,
            oidcRoleMappingEntries: oidcRoleMappingEntries,
            isEditing: isEditing,
            providerDetails: providerDetails,
          });
        }

        if (formValues.type === SsoProviderType.SAML) {
          requestBody.samlConfiguration = buildSamlPayload({
            formValues: formValues,
            emailAttributeKeys,
            roleAttributeKeys,
            samlRoleMappingEntries: samlRoleMappingEntries,
            isEditing: isEditing,
            providerDetails: providerDetails,
          });
        }

        await updateSSOProvider.mutateAsync({ path: { id: providerId }, body: requestBody });
        success({
          title: t('providerUpdated'),
          description: t('providerUpdatedDesc'),
        });
      } else {
        const requestBody: CreateSsoProviderDtoWritable = {
          name: formValues.name,
          type: formValues.type,
        };

        if (formValues.type === SsoProviderType.OIDC) {
          requestBody.oidcConfiguration = buildOidcPayload({
            formValues: formValues,
            scopes,
            usernameClaimPaths,
            emailClaimPaths,
            roleClaimPaths,
            oidcRoleMappingEntries: oidcRoleMappingEntries,
            isEditing: isEditing,
            providerDetails: providerDetails,
          });
        }

        if (formValues.type === SsoProviderType.SAML) {
          requestBody.samlConfiguration = buildSamlPayload({
            formValues: formValues,
            emailAttributeKeys,
            roleAttributeKeys,
            samlRoleMappingEntries: samlRoleMappingEntries,
            isEditing: isEditing,
            providerDetails: providerDetails,
          });
        }

        await createSSOProvider.mutateAsync({ body: requestBody });
        success({
          title: t('providerCreated'),
          description: t('providerCreatedDesc'),
        });
      }
      navigate(SSO_PROVIDERS_LIST_PATH);
    } catch (err) {
      if (licenseRefusal(err)) return;
      const errorDescription = isEditing ? t('failedToUpdate') : t('failedToCreate');
      showError({
        title: t('errorGeneric'),
        description: err instanceof Error ? getApiErrorMessage(err) : errorDescription,
      });
    }
  }, [
    createSSOProvider,
    emailAttributeKeys,
    emailClaimPaths,
    roleClaimPaths,
    roleAttributeKeys,
    formValues,
    isEditing,
    licenseRefusal,
    navigate,
    oidcRoleMappingEntries,
    providerDetails,
    providerId,
    samlRoleMappingEntries,
    samlSigningMaterialsReady,
    scopes,
    showError,
    success,
    t,
    updateSSOProvider,
    usernameClaimPaths,
  ]);
  return {
    ...setters,
    isEditing,
    isLoadingProvider,
    providerDetails,
    formValues,
    showClientSecret,
    setShowClientSecret,
    showSamlProvisioningSecret,
    setShowSamlProvisioningSecret,
    scopes,
    usernameClaimPaths,
    emailClaimPaths,
    emailAttributeKeys,
    roleClaimPaths,
    roleAttributeKeys,
    roles,
    isLoadingRoles,
    oidcRoleMappingEntries,
    samlRoleMappingEntries,
    isSamlProvider,
    isMutationPending,
    isSaveDisabled,
    isSigningMaterialMissing: !samlSigningMaterialsReady,
    onAutoDiscovery,
    setOidc,
    setSaml,
    copyValue,
    handleSamlToggleChange,
    handleSelectChange,
    handleCancel,
    handleSubmit,
  };
}
