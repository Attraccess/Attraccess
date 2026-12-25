import { Description, Input, InputGroup, Label, TextArea, TextField, Tooltip, TooltipContent } from '@heroui/react';
import { Eye, EyeOff } from 'lucide-react';
import { useId } from 'react';
import { RoleMappingsSection } from './RoleMappingsSection';
import { SSOProviderFormApi } from '../useSSOProviderForm';
import { Button, LabeledSwitch, StringListField, useTranslations } from '@attraccess/plugins-frontend-ui';
import { DEFAULT_SAML_ROLE_ATTRIBUTE_KEYS, ROLE_PATH_LIST_MAX_ENTRIES, ROLE_PATH_MAX_LENGTH } from '@attraccess/shared';
import en from '../en.json';
import de from '../de.json';

// The server's defaults (apps/api sso-name-claims.ts), in the order it reads them.
const FIRST_NAME_ATTRIBUTE_KEYS_DEFAULT = 'givenName · http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname';
const LAST_NAME_ATTRIBUTE_KEYS_DEFAULT = 'surname · http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname';

const EMAIL_ATTRIBUTE_KEYS_DEFAULT =
  'email · mail · Email · http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress · urn:oid:1.2.840.113549.1.9.1';

export interface SAMLConfigFormProps {
  form: SSOProviderFormApi;
}

export function SAMLConfigForm({ form }: SAMLConfigFormProps) {
  const { t } = useTranslations({ en, de });
  const signRequestHintId = useId();
  const {
    formValues,
    setSaml,
    emailAttributeKeys,
    setEmailAttributeKeys,
    roleAttributeKeys,
    setRoleAttributeKeys,
    showSamlProvisioningSecret,
    setShowSamlProvisioningSecret,
    samlRoleMappingEntries,
    setSamlRoleMappingEntries,
    handleSamlToggleChange,
    providerDetails,
    roles,
    isLoadingRoles,
  } = form;
  // Single Logout only works with signed messages, so a logout URL also turns signing on.
  const isSigningImplied = !!formValues.samlConfiguration?.logoutURL?.trim();

  return (
    <>
      <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
        <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
          {t('sections.samlIdentityProvider')}
        </h3>
        <TextField
          isRequired={isSigningImplied}
          value={formValues.samlConfiguration?.idpIssuer ?? ''}
          onChange={(v) => setSaml('idpIssuer', v)}
        >
          <Label>{t('idpIssuer')}</Label>
          <Input placeholder="https://idp.example.com/entity" />
        </TextField>
        <TextField value={formValues.samlConfiguration?.logoutURL ?? ''} onChange={(v) => setSaml('logoutURL', v)}>
          <Label>{t('logoutURL')}</Label>
          <Input placeholder="https://idp.example.com/slo" />
        </TextField>
        <p className="text-sm text-muted">{t('samlLogoutHint')}</p>

        <TextField
          isRequired
          value={formValues.samlConfiguration?.entryPoint ?? ''}
          onChange={(v) => setSaml('entryPoint', v)}
        >
          <Label>{t('entryPoint')}</Label>
          <Input
            placeholder="https://idp.example.com/realms/master/protocol/saml"
            data-cy="sso-provider-form-saml-entry-point-input"
          />
        </TextField>

        <TextField isRequired value={formValues.samlConfiguration?.issuer ?? ''} onChange={(v) => setSaml('issuer', v)}>
          <Label>{t('issuer')}</Label>
          <Input placeholder={window.location.origin ?? ''} data-cy="sso-provider-form-saml-issuer-input" />
        </TextField>

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium">{t('certificate')}</label>
          <TextArea
            name="samlConfiguration.certificate"
            value={formValues.samlConfiguration?.certificate ?? ''}
            onChange={(e) => setSaml('certificate', e.target.value)}
            placeholder="MIICmzCCAYMCBg..."
            required
            data-cy="sso-provider-form-saml-certificate-input"
          />
          <p className="text-xs text-default-500">{t('certificateHint')}</p>
        </div>

        <TextField value={formValues.samlConfiguration?.audience ?? ''} onChange={(v) => setSaml('audience', v)}>
          <Label>{t('audience')}</Label>
          <Input placeholder={window.location.origin ?? ''} data-cy="sso-provider-form-saml-audience-input" />
        </TextField>
      </section>

      <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
        <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
          {t('sections.samlAttributes')}
        </h3>
        <StringListField
          label={t('emailAttributeKeys')}
          description={t('emailAttributeKeysHint')}
          values={emailAttributeKeys}
          onChange={setEmailAttributeKeys}
          placeholder="mail"
          emptyHint={t('emailAttributeKeysEmptyHint', { defaults: EMAIL_ATTRIBUTE_KEYS_DEFAULT })}
          data-cy="sso-provider-form-saml-email-attribute-keys-input"
        />
        <TextField
          value={formValues.samlConfiguration?.firstNameClaimPath ?? ''}
          onChange={(v) => setSaml('firstNameClaimPath', v)}
        >
          <Label>{t('firstNameAttributeKey')}</Label>
          <Input placeholder="givenName" data-cy="sso-provider-form-saml-first-name-attribute-input" />
          <Description>{t('nameAttributeKeyHint', { defaults: FIRST_NAME_ATTRIBUTE_KEYS_DEFAULT })}</Description>
        </TextField>
        <TextField
          value={formValues.samlConfiguration?.lastNameClaimPath ?? ''}
          onChange={(v) => setSaml('lastNameClaimPath', v)}
        >
          <Label>{t('lastNameAttributeKey')}</Label>
          <Input placeholder="surname" data-cy="sso-provider-form-saml-last-name-attribute-input" />
          <Description>{t('nameAttributeKeyHint', { defaults: LAST_NAME_ATTRIBUTE_KEYS_DEFAULT })}</Description>
        </TextField>
        <StringListField
          label={t('roleAttributeKeys')}
          description={t('roleAttributeKeysHint')}
          values={roleAttributeKeys}
          onChange={setRoleAttributeKeys}
          placeholder="roles"
          emptyHint={t('defaultsUsed', { defaults: DEFAULT_SAML_ROLE_ATTRIBUTE_KEYS.join(' · ') })}
          maxEntries={ROLE_PATH_LIST_MAX_ENTRIES}
          maxLength={ROLE_PATH_MAX_LENGTH}
          data-cy="sso-provider-form-saml-role-attribute-keys-input"
        />
      </section>

      <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
        <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">
          {t('sections.samlProvisioning')}
        </h3>
        <TextField
          value={formValues.samlConfiguration?.provisioningSecret ?? ''}
          onChange={(v) => setSaml('provisioningSecret', v)}
        >
          <Label>{t('samlProvisioningSecret')}</Label>
          <InputGroup>
            <Input
              type={showSamlProvisioningSecret ? 'text' : 'password'}
              placeholder="••••••••••••••••"
              data-cy="sso-provider-form-saml-provisioning-secret-input"
            />
            <Tooltip>
              <Button
                variant="ghost"
                isIconOnly
                aria-label={
                  showSamlProvisioningSecret ? t('hideSamlProvisioningSecret') : t('showSamlProvisioningSecret')
                }
                onPress={() => setShowSamlProvisioningSecret(!showSamlProvisioningSecret)}
                data-cy="sso-provider-form-saml-provisioning-secret-toggle-button"
              >
                {showSamlProvisioningSecret ? <EyeOff size={16} /> : <Eye size={16} />}
              </Button>
              <TooltipContent>
                {showSamlProvisioningSecret ? t('hideSamlProvisioningSecret') : t('showSamlProvisioningSecret')}
              </TooltipContent>
            </Tooltip>
          </InputGroup>
          <Description>{t('samlProvisioningSecretHint')}</Description>
        </TextField>
      </section>

      <RoleMappingsSection
        variant="saml"
        roles={roles}
        isLoadingRoles={isLoadingRoles}
        entries={samlRoleMappingEntries}
        onChange={setSamlRoleMappingEntries}
      />

      <section className="w-full flex flex-col gap-4 pt-6 border-t border-default-200 first:pt-0 first:border-t-0">
        <h3 className="text-sm uppercase tracking-wide font-semibold text-default-700">{t('sections.samlSigning')}</h3>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium">{t('spSigningCertificate')}</label>
          <TextArea
            name="samlConfiguration.spSigningCertificate"
            value={formValues.samlConfiguration?.spSigningCertificate ?? ''}
            onChange={(e) => setSaml('spSigningCertificate', e.target.value)}
            placeholder="MIICmzCCAYMCBg..."
            data-cy="sso-provider-form-saml-sp-certificate-input"
          />
          <p className="text-xs text-default-500">{t('spSigningCertificateHint')}</p>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium">{t('spSigningPrivateKey')}</label>
          <TextArea
            name="samlConfiguration.spSigningPrivateKey"
            value={formValues.samlConfiguration?.spSigningPrivateKey ?? ''}
            onChange={(e) => setSaml('spSigningPrivateKey', e.target.value)}
            placeholder="-----BEGIN PRIVATE KEY-----"
            data-cy="sso-provider-form-saml-sp-private-key-input"
          />
          <p className="text-xs text-default-500">
            {providerDetails?.samlConfiguration?.spSigningKeyEncryptionKeyId
              ? t('spSigningPrivateKeyHintExisting')
              : t('spSigningPrivateKeyHint')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-4">
          <div className="flex flex-col gap-1">
            <LabeledSwitch
              isSelected={isSigningImplied || (formValues.samlConfiguration?.signRequest ?? false)}
              isDisabled={isSigningImplied}
              onChange={(value) => handleSamlToggleChange('signRequest', value)}
              aria-describedby={isSigningImplied ? signRequestHintId : undefined}
              contentClassName="items-start"
              data-cy="sso-provider-form-saml-sign-request-switch"
            >
              {t('signRequest')}
            </LabeledSwitch>
            {isSigningImplied && (
              <p id={signRequestHintId} className="text-xs text-default-500">
                {t('signRequestImplied')}
              </p>
            )}
          </div>
          <LabeledSwitch
            isSelected={formValues.samlConfiguration?.wantAssertionsSigned ?? false}
            onChange={(value) => handleSamlToggleChange('wantAssertionsSigned', value)}
            contentClassName="items-start"
            data-cy="sso-provider-form-saml-assertions-signed-switch"
          >
            {t('wantAssertionsSigned')}
          </LabeledSwitch>
          <LabeledSwitch
            isSelected={formValues.samlConfiguration?.wantAuthnResponseSigned ?? true}
            onChange={(value) => handleSamlToggleChange('wantAuthnResponseSigned', value)}
            contentClassName="items-start"
            data-cy="sso-provider-form-saml-response-signed-switch"
          >
            {t('wantAuthnResponseSigned')}
          </LabeledSwitch>
          <LabeledSwitch
            isSelected={formValues.samlConfiguration?.forceAuthn ?? false}
            onChange={(value) => handleSamlToggleChange('forceAuthn', value)}
            contentClassName="items-start"
            data-cy="sso-provider-form-saml-force-authn-switch"
          >
            {t('forceAuthn')}
          </LabeledSwitch>
        </div>
      </section>
    </>
  );
}
